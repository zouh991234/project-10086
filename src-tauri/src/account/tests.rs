use super::*;

#[test]
fn only_a_fixed_https_host_and_application_directory() {
    assert_eq!(
        endpoint::parse("https://play.example.invalid/forest-alpha/test_1/api/v1/"),
        Some(("play.example.invalid", "/forest-alpha/test_1/api/v1/"))
    );
    for invalid in [
        "",
        "http://play.invalid/game/api/v1/",
        "https://127.0.0.1/game/api/v1/",
        "https://play.invalid:443/game/api/v1/",
        "https://test@play.invalid/game/api/v1/",
        "https://play.invalid/api/v1/",
        "https://play.invalid/game//api/v1/",
        "https://play.invalid/game/../api/v1/",
        "https://play.invalid/a%2fb/api/v1/",
        "https://play.invalid/game/api/v1/?x",
        "https://play.invalid/game/api/v1/#x",
        "https://play.invalid/game/api/v1",
        "https://play.invalid/game/api/v2/",
    ] {
        assert!(endpoint::parse(invalid).is_none());
    }
}

#[test]
fn known_actions_use_fixed_methods_and_player_scope() {
    let id = "a0000000-bbbb-4000-8000-0123456789ab";
    for (action, method, route, scoped) in [
        ("session", "GET", "session", false),
        ("register", "POST", "register", false),
        ("login", "POST", "login", false),
        ("logout", "POST", "logout", true),
        ("password", "POST", "password", true),
        ("delete", "POST", "delete", true),
        ("readSave", "GET", "save", true),
        ("writeSave", "PUT", "save", true),
        ("getPrivacy", "GET", "privacy", true),
        ("sendPrivacy", "POST", "privacy", true),
    ] {
        let body = if action == "sendPrivacy" {
            json!({"kind":"access"})
        } else {
            json!({})
        };
        let r = Request::new(action, body.clone(), scoped.then(|| id.to_string())).unwrap();
        assert_eq!((r.method, r.route), (method, route));
        let headers = r.headers("play.invalid");
        assert!(
            headers
                .starts_with("Origin: https://play.invalid\r\nContent-Type: application/json\r\n")
        );
        assert_eq!(headers.contains(&format!("X-Player-Id: {id}\r\n")), scoped);
        assert!(!headers.contains("Cookie"));
        assert_eq!(r.bytes.is_empty(), method == "GET");
        assert!(Request::new(action, body, (!scoped).then(|| id.to_string())).is_err());
    }
}

#[test]
fn invalid_data_never_becomes_an_http_request() {
    assert!(Request::new("get", Value::Null, None).is_err());
    assert!(Request::new("session", json!({"unexpected":true}), None).is_err());
    assert!(Request::new("login", json!([]), None).is_err());
    for id in ["", "abc\r\n", "name with spaces", "账号"] {
        assert!(Request::new("readSave", Value::Null, Some(id.into())).is_err());
    }
    let body = json!({"save":"星".repeat(MAX_REQUEST/3)});
    assert!(matches!(
        Request::new("writeSave", body, Some("a_1".into())),
        Err(TOO_LARGE)
    ));
}

#[test]
fn response_only_returns_required_fields() {
    let session = Request::new("session", Value::Null, None).unwrap();
    assert_eq!(
        session.response(200, br#"{"user":null}"#).unwrap(),
        json!({"status":200,"data":{"user":null}})
    );
    let raw = br#"{"user":{"id":"123","name":"alpha","internal":4},"aux":1}"#;
    assert_eq!(
        session.response(200, raw).unwrap()["data"],
        json!({"user":{"id":"123","name":"alpha"}})
    );
    let save = Request::new("readSave", Value::Null, Some("a_1".into())).unwrap();
    let raw = br#"{"revision":3,"save":{"version":1},"aux":true}"#;
    assert_eq!(
        save.response(200, raw).unwrap()["data"],
        json!({"revision":3,"save":{"version":1}})
    );
    let conflict = save
        .response(
            409,
            br#"{"error":"conflict","message":"expected","internal":0}"#,
        )
        .unwrap();
    assert_eq!(
        conflict,
        json!({"status":409,"data":{"error":"conflict","message":"expected"}})
    );
    let out = Request::new("logout", Value::Null, Some("a_1".into())).unwrap();
    assert_eq!(
        out.response(200, br#"{"ok":true,"aux":1}"#).unwrap()["data"],
        json!({"ok":true})
    );
}

#[test]
fn only_explicit_privacy_actions_can_be_sent() {
    for kind in ["access", "correct", "remove", "other", "cancel"] {
        let body = json!({"kind": kind});
        let r = Request::new("sendPrivacy", body.clone(), Some("a_1".into())).unwrap();
        assert_eq!(serde_json::from_slice::<Value>(&r.bytes).unwrap(), body);
    }
    for invalid in [
        Value::Null,
        json!({}),
        json!({"kind":42}),
        json!({"kind":"unknown"}),
        json!({"kind":"other","text":"unexpected"}),
    ] {
        assert!(Request::new("sendPrivacy", invalid, Some("a_1".into())).is_err());
    }
}

#[test]
fn privacy_only_exposes_the_player_request_and_optional_reply() {
    for (action, body) in [
        ("getPrivacy", Value::Null),
        ("sendPrivacy", json!({"kind":"cancel"})),
    ] {
        let req = Request::new(action, body, Some("a_1".into())).unwrap();
        assert_eq!(
            req.response(200, br#"{"request":null,"aux":1}"#).unwrap()["data"],
            json!({"request":null})
        );
        for kind in ["access", "correct", "remove", "other"] {
            for status in ["open", "answered"] {
                let mut expected = json!({"id":"a", "kind":kind,"status":status,"createdAt":1234});
                if status == "answered" {
                    expected["answer"] = json!("已答复");
                }
                let mut record = expected.clone();
                record["internal"] = json!(42);
                let bytes = serde_json::to_vec(&json!({"request":record,"aux":1})).unwrap();
                assert_eq!(
                    req.response(200, &bytes).unwrap()["data"],
                    json!({"request":expected})
                );
            }
        }
        for change in [
            json!({"id":0}),
            json!({"kind":"cancel"}),
            json!({"createdAt":"today"}),
            json!({"status":"closed"}),
            json!({"answer":true}),
        ] {
            let mut record = json!({"id":"a","kind":"other","status":"open","createdAt":1});
            record
                .as_object_mut()
                .unwrap()
                .extend(change.as_object().unwrap().clone());
            let bytes = serde_json::to_vec(&json!({"request":record})).unwrap();
            assert!(req.response(200, &bytes).is_err());
        }
        assert!(req.response(200, br#"{"ok":true}"#).is_err());
    }
}

#[test]
fn stale_logout_does_not_clear_another_session() {
    assert!(Request::new("logout", Value::Null, None).is_err());
    let req = Request::new("logout", Value::Null, Some("a_1".into())).unwrap();
    assert!(!req.closes_session(&req.response(409, br#"{"error":"changed"}"#)));
    assert!(!req.closes_session(&Err(UNAVAILABLE)));
    assert!(req.closes_session(&req.response(200, br#"{"ok":true}"#)));
}

#[test]
fn redirects_unexpected_shapes_and_oversized_responses_are_not_returned() {
    let session = Request::new("session", Value::Null, None).unwrap();
    assert!(session.response(302, br#"{"user":null}"#).is_err());
    assert!(session.response(200, b"not JSON").is_err());
    assert!(
        session
            .response(200, br#"{"user":{"name":"alpha"}}"#)
            .is_err()
    );
    assert_eq!(
        session.response(200, &vec![0; MAX_RESPONSE + 1]),
        Err(TOO_LARGE)
    );
}
