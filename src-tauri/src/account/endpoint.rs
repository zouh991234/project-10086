/// 仅供打包者配置。主机和路径分开传给 WinHTTP，拒绝需要 URL 规范化的输入。
pub fn parse(raw: &str) -> Option<(&str, &str)> {
    let authority = raw.strip_prefix("https://")?;
    let (host, path) = authority.split_once('/')?;
    let prefix = path.strip_suffix("/api/v1/")?;
    let valid_host = host.len() <= 253
        && host.contains('.')
        && host
            .rsplit('.')
            .next()?
            .bytes()
            .any(|c| c.is_ascii_alphabetic())
        && host.split('.').all(|part| {
            (1..=63).contains(&part.len())
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        });
    let valid_path = path.len() <= 1024
        && prefix.split('/').all(|part| {
            !part.is_empty()
                && part != "."
                && part != ".."
                && part
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"-._~".contains(&c))
        });
    (valid_host && valid_path).then_some((host, &authority[host.len()..]))
}
