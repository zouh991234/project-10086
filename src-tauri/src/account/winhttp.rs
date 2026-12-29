//! 同步 WinHTTP 仅在账号工作线程使用。句柄按请求、连接、会话的顺序释放。
use super::{MAX_RESPONSE, Reply, Request, TOO_LARGE, UNAVAILABLE};
use std::{
    ffi::c_void,
    ptr::{NonNull, null, null_mut},
    time::{Duration, Instant},
};
use windows_sys::Win32::Networking::WinHttp::*;

pub(super) struct Handle(NonNull<c_void>);

impl Handle {
    fn new(raw: *mut c_void) -> Result<Self, &'static str> {
        NonNull::new(raw).map(Self).ok_or(UNAVAILABLE)
    }

    fn raw(&self) -> *mut c_void {
        self.0.as_ptr()
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        // SAFETY: 仅包装 WinHTTP 的非空句柄，不复制所有权，析构时已结束同步调用。
        unsafe {
            WinHttpCloseHandle(self.raw());
        }
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

fn check(result: i32) -> Result<(), &'static str> {
    if result == 0 {
        Err(UNAVAILABLE)
    } else {
        Ok(())
    }
}

fn open() -> Result<Handle, &'static str> {
    // SAFETY: 固定 UTF-16 字符串以零结尾。同步模式下参数在函数返回前有效。
    unsafe {
        let session = Handle::new(WinHttpOpen(
            wide("Yadeng").as_ptr(),
            WINHTTP_ACCESS_TYPE_NO_PROXY,
            null(),
            null(),
            0,
        ))?;
        check(WinHttpSetTimeouts(session.raw(), 4000, 4000, 6000, 10000))?;
        Ok(session)
    }
}

pub(super) fn send(session: &mut Option<Handle>, host: &str, base: &str, req: &Request) -> Reply {
    let session = match session {
        Some(s) => s,
        None => session.insert(open()?),
    };
    let headers = wide(&req.headers(host));
    let body_len = req.bytes.len() as u32;
    let body = if body_len == 0 {
        null()
    } else {
        req.bytes.as_ptr().cast()
    };
    let started = Instant::now();
    let mut status = 0u32;
    let mut bytes = Vec::new();
    // SAFETY: 主机与相对路径已经验证，使用标准 HTTPS 端口和系统证书校验。
    // 非空句柄由 Handle 独占。所有缓冲区都延续至同步调用完成，长度按 API 分别以字节或宽字符计。
    unsafe {
        let connection = Handle::new(WinHttpConnect(
            session.raw(),
            wide(host).as_ptr(),
            INTERNET_DEFAULT_HTTPS_PORT,
            0,
        ))?;
        let request = Handle::new(WinHttpOpenRequest(
            connection.raw(),
            wide(req.method).as_ptr(),
            wide(&format!("{base}{}", req.route)).as_ptr(),
            null(),
            null(),
            null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        let h = request.raw();
        // 仅允许本会话 Cookie，禁止自动跳转和系统账号自动认证。
        let disabled = WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_AUTHENTICATION;
        check(WinHttpSetOption(
            h,
            WINHTTP_OPTION_DISABLE_FEATURE,
            (&disabled as *const u32).cast(),
            size_of::<u32>() as u32,
        ))?;
        check(WinHttpSendRequest(
            h,
            headers.as_ptr(),
            (headers.len() - 1) as u32,
            body,
            body_len,
            body_len,
            0,
        ))?;
        check(WinHttpReceiveResponse(h, null_mut()))?;
        let mut length = size_of::<u32>() as u32;
        check(WinHttpQueryHeaders(
            h,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            null(),
            (&mut status as *mut u32).cast(),
            &mut length,
            null_mut(),
        ))?;
        let mut chunk = [0u8; 8192];
        loop {
            if started.elapsed() > Duration::from_secs(20) {
                return Err(UNAVAILABLE);
            }
            let mut read = 0;
            check(WinHttpReadData(
                h,
                chunk.as_mut_ptr().cast(),
                chunk.len() as u32,
                &mut read,
            ))?;
            if read == 0 {
                break;
            }
            if bytes.len() + read as usize > MAX_RESPONSE {
                return Err(TOO_LARGE);
            }
            bytes.extend_from_slice(&chunk[..read as usize]);
        }
    }
    req.response(status, &bytes)
}
