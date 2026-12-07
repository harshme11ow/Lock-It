use reqwest::{redirect::Policy, Client, Url};
use serde_json::Value;
use std::{
    sync::OnceLock,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::AppHandle;

const MAX_REQUEST: usize = 2 * 1024 * 1024;
const MAX_RESPONSE: usize = 6 * 1024 * 1024;
static CLIENT: OnceLock<Client> = OnceLock::new();

fn endpoint(input: &str) -> Result<Url, String> {
    let base = Url::parse(input.trim()).map_err(|_| "Invalid synchronization URL.")?;
    let path = base.path().trim_end_matches('/');
    if base.scheme() != "https"
        || !base.domain().is_some_and(|name| name.ends_with(".ts.net"))
        || !base.username().is_empty()
        || base.password().is_some()
        || base.query().is_some()
        || base.fragment().is_some()
        || !path.ends_with("/api/v1")
        || !path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'/')
    {
        return Err("Enter the private Tailscale HTTPS API URL ending in /api/v1.".into());
    }
    let mut clean = base.clone();
    clean.set_path(path);
    Ok(clean)
}

fn valid_token(token: &str) -> bool {
    token.len() == 46
        && token.starts_with("li_")
        && token.as_bytes()[3..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || *c == b'-' || *c == b'_')
}

#[cfg(windows)]
mod credentials {
    use windows::{
        core::{PCWSTR, PWSTR},
        Win32::Security::Credentials::{
            CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
            CRED_TYPE_GENERIC,
        },
    };

    fn target(key: &str) -> Vec<u16> {
        key.encode_utf16().chain([0]).collect()
    }

    pub fn read(key: &str) -> Result<String, String> {
        let name = target(key);
        let mut credential = std::ptr::null_mut::<CREDENTIALW>();
        // Credential Manager owns this buffer until CredFree.
        unsafe {
            CredReadW(
                PCWSTR(name.as_ptr()),
                CRED_TYPE_GENERIC,
                None,
                &mut credential,
            )
            .map_err(|_| "Device credential is missing. Reconnect from Settings.")?;
            let value = if (*credential).CredentialBlobSize == 46
                && !(*credential).CredentialBlob.is_null()
            {
                let bytes = std::slice::from_raw_parts((*credential).CredentialBlob, 46);
                std::str::from_utf8(bytes)
                    .ok()
                    .filter(|token| super::valid_token(token))
                    .map(str::to_owned)
            } else {
                None
            };
            CredFree(credential.cast());
            value.ok_or_else(|| "Device credential is invalid.".into())
        }
    }

    pub fn write(key: &str, token: &str) -> Result<(), String> {
        let mut name = target(key);
        let mut bytes = token.as_bytes().to_vec();
        let credential = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: PWSTR(name.as_mut_ptr()),
            CredentialBlobSize: bytes.len() as u32,
            CredentialBlob: bytes.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..Default::default()
        };
        // CredWriteW copies the supplied buffers before returning.
        let outcome = unsafe { CredWriteW(&credential, 0) };
        bytes.fill(0);
        outcome
            .map_err(|_| "Windows Credential Manager could not save the device credential.".into())
    }

    pub fn delete(key: &str) -> Result<(), String> {
        let name = target(key);
        match unsafe { CredDeleteW(PCWSTR(name.as_ptr()), CRED_TYPE_GENERIC, None) } {
            Ok(()) => Ok(()),
            Err(error) if error.code().0 as u32 == 0x80070490 => Ok(()),
            Err(_) => {
                Err("Windows Credential Manager could not remove the device credential.".into())
            }
        }
    }
}

#[cfg(not(windows))]
mod credentials {
    const UNAVAILABLE: &str = "Secure device enrollment is currently available on Windows.";
    pub fn read(_: &str) -> Result<String, String> {
        Err(UNAVAILABLE.into())
    }
    pub fn write(_: &str, _: &str) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
    pub fn delete(_: &str) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
}

fn key(app: &AppHandle, url: &Url) -> String {
    format!("{}:pi-sync:{}", app.config().identifier, url)
}

#[tauri::command]
pub fn pi_store_credential(app: AppHandle, url: String, token: String) -> Result<(), String> {
    if !valid_token(&token) {
        return Err("Enter a valid Lock It device credential.".into());
    }
    credentials::write(&key(&app, &endpoint(&url)?), &token)
}

#[tauri::command]
pub fn pi_forget_credential(app: AppHandle, url: String) -> Result<(), String> {
    credentials::delete(&key(&app, &endpoint(&url)?))
}

#[tauri::command]
pub async fn pi_request(
    app: AppHandle,
    url: String,
    token: Option<String>,
    body: Option<Value>,
) -> Result<Value, String> {
    let base = endpoint(&url)?;
    let token = match token {
        Some(value) if valid_token(&value) => value,
        Some(_) => return Err("Enter a valid Lock It device credential.".into()),
        None => credentials::read(&key(&app, &base))?,
    };
    let client = match CLIENT.get() {
        Some(client) => client,
        None => {
            let client = Client::builder()
                .no_proxy()
                .redirect(Policy::none())
                .connect_timeout(Duration::from_secs(5))
                .timeout(Duration::from_secs(15))
                .pool_idle_timeout(Duration::from_secs(45))
                .build()
                .map_err(|_| "Could not initialize synchronization transport.")?;
            CLIENT.get_or_init(|| client)
        }
    };
    let request = if let Some(body) = body {
        let encoded = body.to_string();
        if encoded.len() > MAX_REQUEST {
            return Err("The synchronization batch exceeds the request limit.".into());
        }
        client
            .post(format!("{base}/exchange"))
            .header("Content-Type", "application/json")
            .body(encoded)
    } else {
        client.get(format!("{base}/device"))
    };
    let mut response = request
        .bearer_auth(token)
        .send()
        .await
        .map_err(|_| "HarshyPi is unavailable. Your changes are saved on this device.")?;
    match response.status().as_u16() {
        200 => (),
        401 | 403 => return Err("HarshyPi rejected this device credential.".into()),
        409 => return Err(
            "The server version or change cursor differs. Check the server before reconnecting."
                .into(),
        ),
        429 => return Err("HarshyPi is limiting requests. Sync will retry.".into()),
        500..=599 => {
            return Err("HarshyPi is unavailable. Your changes are saved on this device.".into())
        }
        _ => return Err("HarshyPi rejected the synchronization request.".into()),
    }
    let mut received = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Could not read the HarshyPi response.")?
    {
        if received.len() + chunk.len() > MAX_RESPONSE {
            return Err("The HarshyPi response exceeds the size limit.".into());
        }
        received.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&received).map_err(|_| "HarshyPi returned an invalid response.".into())
}

#[tauri::command]
pub async fn pi_backup_workspace(app: AppHandle) -> Result<(), String> {
    let path = super::workspace_path(&app, "personal")?;
    tauri::async_runtime::spawn_blocking(move || {
        let db = super::database::connect(&path)
            .map_err(|_| "Could not open the local database for backup.")?;
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| "Check the system clock.")?
            .as_millis();
        let file = path.with_file_name(format!("lock-it-before-sync-{stamp}.sqlite3"));
        db.execute("VACUUM INTO ?1", [file.to_string_lossy().as_ref()])
            .map_err(|_| "Could not back up the workspace. Free disk space and retry.")?;
        Ok(())
    })
    .await
    .map_err(|_| "The local backup did not complete.")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_private_base_urls_and_rejects_credential_redirection() {
        assert!(endpoint("https://pi.example.ts.net:8443/lock-it/api/v1/").is_ok());
        for url in [
            "http://pi.example.ts.net/api/v1",
            "https://pi.example.ts.net.evil.test/api/v1",
            "https://user@pi.example.ts.net/api/v1",
            "https://pi.example.ts.net/api/v1?target=elsewhere",
            "https://pi.example.ts.net/api/v1#route",
        ] {
            assert!(endpoint(url).is_err(), "{url}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn credential_manager_round_trip_uses_an_isolated_test_entry() {
        let key = format!(
            "com.lockit.accountability.test:pi-sync:{}",
            std::process::id()
        );
        let token = format!("li_{}", "A".repeat(43));
        credentials::write(&key, &token).unwrap();
        let value = credentials::read(&key);
        credentials::delete(&key).unwrap();
        assert_eq!(value.unwrap(), token);
        assert!(credentials::read(&key).is_err());
    }
}
