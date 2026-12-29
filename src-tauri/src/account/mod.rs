mod endpoint;
mod winhttp;

use serde_json::{Value, json};
use std::sync::mpsc::{self, SyncSender, TrySendError};
use tauri::{State, WebviewWindow, async_runtime};

const INVALID: &str = "账号请求参数无效";
const UNAVAILABLE: &str = "暂时无法连接账号服务，请稍后再试";
const BAD_RESPONSE: &str = "账号服务返回了无法识别的结果";
const TOO_LARGE: &str = "同步数据过大";
const MAX_REQUEST: usize = 256 * 1024;
const MAX_RESPONSE: usize = MAX_REQUEST + 16 * 1024;

type Reply = Result<Value, &'static str>;

fn privacy_kind(kind: Option<&str>) -> bool {
    matches!(kind, Some("access" | "correct" | "remove" | "other"))
}

struct Request {
    method: &'static str,
    route: &'static str,
    player_id: Option<String>,
    bytes: Vec<u8>,
}

impl Request {
    fn new(action: &str, body: Value, player_id: Option<String>) -> Result<Self, &'static str> {
        let (method, route, needs_id) = match action {
            "register" => ("POST", "register", false),
            "login" => ("POST", "login", false),
            "session" => ("GET", "session", false),
            "logout" => ("POST", "logout", true),
            "password" => ("POST", "password", true),
            "delete" => ("POST", "delete", true),
            "readSave" => ("GET", "save", true),
            "writeSave" => ("PUT", "save", true),
            "getPrivacy" => ("GET", "privacy", true),
            "sendPrivacy" => ("POST", "privacy", true),
            _ => return Err(INVALID),
        };
        if needs_id != player_id.is_some()
            || player_id.as_deref().is_some_and(|id| {
                !(1..=128).contains(&id.len())
                    || !id
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
            })
        {
            return Err(INVALID);
        }
        if action == "sendPrivacy" {
            let fields = body.as_object().ok_or(INVALID)?;
            let kind = fields.get("kind").and_then(Value::as_str);
            if fields.len() != 1 || !(privacy_kind(kind) || kind == Some("cancel")) {
                return Err(INVALID);
            }
        }
        let bytes = match (method, body) {
            ("GET", Value::Null) => vec![],
            ("GET", Value::Object(map)) if map.is_empty() => vec![],
            ("GET", _) => return Err(INVALID),
            ("POST", Value::Null) if route == "logout" => b"{}".to_vec(),
            (_, value @ Value::Object(_)) => serde_json::to_vec(&value).map_err(|_| INVALID)?,
            _ => return Err(INVALID),
        };
        if bytes.len() > MAX_REQUEST {
            return Err(TOO_LARGE);
        }
        Ok(Self {
            method,
            route,
            player_id,
            bytes,
        })
    }

    fn headers(&self, host: &str) -> String {
        let mut value = format!(
            "Origin: https://{host}\r\nContent-Type: application/json\r\nAccept: application/json\r\n"
        );
        if let Some(id) = &self.player_id {
            value.push_str(&format!("X-Player-Id: {id}\r\n"));
        }
        value
    }

    // 原生会话和 HTTP 头永远留在 WinHTTP。只回传约定的业务字段。
    fn response(&self, status: u32, raw: &[u8]) -> Reply {
        if raw.len() > MAX_RESPONSE {
            return Err(TOO_LARGE);
        }
        if !(200..300).contains(&status) && !(400..600).contains(&status) {
            return Err(BAD_RESPONSE);
        }
        let mut data: Value = serde_json::from_slice(raw).map_err(|_| BAD_RESPONSE)?;
        let fields = data.as_object_mut().ok_or(BAD_RESPONSE)?;
        if status >= 400 {
            fields.retain(|key, v| matches!(key.as_str(), "error" | "message") && v.is_string());
        } else {
            match self.route {
                "register" | "login" | "session" => {
                    fields.retain(|key, _| key == "user");
                    match fields.get_mut("user") {
                        Some(Value::Object(user)) => {
                            user.retain(|key, v| {
                                matches!(key.as_str(), "id" | "name") && v.is_string()
                            });
                            if user.len() != 2 {
                                return Err(BAD_RESPONSE);
                            }
                        }
                        Some(Value::Null) if self.route == "session" => {}
                        _ => return Err(BAD_RESPONSE),
                    }
                }
                "save" => {
                    fields.retain(|key, _| matches!(key.as_str(), "revision" | "save"));
                    if !fields.get("revision").is_some_and(Value::is_u64)
                        || !matches!(fields.get("save"), Some(Value::Object(_) | Value::Null))
                    {
                        return Err(BAD_RESPONSE);
                    }
                }
                "privacy" => {
                    fields.retain(|key, _| key == "request");
                    match fields.get_mut("request") {
                        Some(Value::Null) => {}
                        Some(Value::Object(record)) => {
                            record.retain(|key, _| {
                                matches!(
                                    key.as_str(),
                                    "id" | "kind" | "createdAt" | "status" | "answer"
                                )
                            });
                            if !record.get("id").is_some_and(Value::is_string)
                                || !privacy_kind(record.get("kind").and_then(Value::as_str))
                                || !record.get("createdAt").is_some_and(Value::is_number)
                                || !matches!(
                                    record.get("status").and_then(Value::as_str),
                                    Some("open" | "answered")
                                )
                                || record.get("answer").is_some_and(|value| !value.is_string())
                            {
                                return Err(BAD_RESPONSE);
                            }
                        }
                        _ => return Err(BAD_RESPONSE),
                    }
                }
                _ => {
                    if fields.get("ok") != Some(&Value::Bool(true)) {
                        return Err(BAD_RESPONSE);
                    }
                    fields.retain(|key, _| key == "ok");
                }
            }
        }
        Ok(json!({"status": status, "data": data}))
    }

    fn closes_session(&self, result: &Reply) -> bool {
        // 旧页面发来的退出请求可能被服务端拒绝，此时仍须保留新账号的本机会话。
        matches!(self.route, "logout" | "delete")
            && result.as_ref().is_ok_and(|v| v["data"]["ok"] == true)
    }
}

type Job = (Request, async_runtime::Sender<Reply>);
pub struct Accounts(SyncSender<Job>);

impl Accounts {
    pub fn new(url: &'static str) -> Self {
        let (host, base) = endpoint::parse(url).expect("账号地址未通过构建校验");
        // 每个进程只有一个有界串行队列。原生会话句柄始终归工作线程独占，不跨线程传指针。
        let (sender, receiver) = mpsc::sync_channel::<Job>(4);
        let worker = std::thread::Builder::new()
            .name("account".into())
            .spawn(move || {
                let mut session = None;
                for (req, reply) in receiver {
                    if reply.is_closed() {
                        continue;
                    }
                    // 登录凭据只在当前进程里。刚启动或已退出时无需等网络超时。
                    let result = if req.route == "session" && session.is_none() {
                        Ok(json!({"status": 200, "data": {"user": null}}))
                    } else {
                        winhttp::send(&mut session, host, base, &req)
                    };
                    if req.closes_session(&result) {
                        session = None;
                    }
                    // 页面关闭后接收方可能已释放。不会自动重试有副作用的请求。
                    let _ = reply.try_send(result);
                }
            });
        if worker.is_err() {
            eprintln!("账号服务线程不可用，仍可离线游玩");
        }
        Self(sender)
    }
}

#[tauri::command]
pub async fn account_request(
    window: WebviewWindow,
    accounts: State<'_, Accounts>,
    action: String,
    body: Value,
    player_id: Option<String>,
) -> Reply {
    if window.label() != "main"
        || window.url().map_err(|_| INVALID)?.as_str() != "https://tauri.localhost/"
    {
        return Err(INVALID);
    }
    let req = Request::new(&action, body, player_id)?;
    let (reply, mut output) = async_runtime::channel(1);
    accounts.0.try_send((req, reply)).map_err(|e| match e {
        TrySendError::Full(_) => "账号操作过于频繁，请稍后再试",
        TrySendError::Disconnected(_) => UNAVAILABLE,
    })?;
    output.recv().await.ok_or(UNAVAILABLE)?
}

#[cfg(test)]
mod tests;
