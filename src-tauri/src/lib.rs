use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

#[derive(serde::Serialize)]
struct ImportedFileInfo {
    name: String,
    original_path: String,
    final_path: String,
    moved: bool,
    bytes: Vec<u8>,
}

fn root_setting_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("local-library-root.json"))
}

#[tauri::command]
async fn get_local_library_root(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = root_setting_path(&app)?;
    if !path.exists() { return Ok(None); }
    serde_json::from_str(&fs::read_to_string(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

fn get_library_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let path = root_setting_path(app)?;
    let content = fs::read_to_string(path).map_err(|_| "Selecione a pasta local dos modelos para continuar".to_string())?;
    let root: String = serde_json::from_str(&content).map_err(|e| e.to_string())?;
    let directory = PathBuf::from(root);
    if !directory.is_dir() { return Err("A pasta local não está disponível. Selecione a pasta novamente.".into()); }
    Ok(directory)
}

#[tauri::command]
async fn set_local_library_root(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let root = PathBuf::from(&path);
    if !root.is_absolute() || !root.is_dir() { return Err("Selecione uma pasta existente".into()); }
    fs::create_dir_all(root.join("models")).map_err(|e| e.to_string())?;
    let setting = root_setting_path(&app)?;
    fs::create_dir_all(setting.parent().ok_or("Caminho de configuração inválido")?).map_err(|e| e.to_string())?;
    fs::write(setting, serde_json::to_string(&path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

fn get_app_models_directory(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let models_dir = get_library_root(app)?.join("models");
    fs::create_dir_all(&models_dir).map_err(|e| e.to_string())?;
    Ok(models_dir)
}

fn is_local_model_asset_name(name: &str) -> bool {
    Path::new(name).file_name().and_then(|part| part.to_str()) == Some(name)
        && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
        && (name.ends_with(".glb") || name.ends_with(".gltf") || name.ends_with(".thumb.png")
            || (name.starts_with("ground-") && [".jpg", ".png", ".webp", ".avif"].iter().any(|extension| name.ends_with(*extension))))
}

#[tauri::command]
async fn write_local_model(app: tauri::AppHandle, file_name: String, bytes: Vec<u8>) -> Result<String, String> {
    if !is_local_model_asset_name(&file_name) {
        return Err("Nome de arquivo do modelo inválido".into());
    }
    let directory = get_app_models_directory(&app)?;
    let destination = directory.join(&file_name);
    if destination.is_file() && fs::read(&destination).map_err(|e| e.to_string())? == bytes {
        return Ok(destination.to_string_lossy().to_string());
    }
    let temporary = directory.join(format!("{}.tmp", file_name));
    fs::write(&temporary, bytes).map_err(|e| e.to_string())?;
    let destination = directory.join(file_name);
    fs::rename(temporary, &destination).map_err(|e| e.to_string())?;
    Ok(destination.to_string_lossy().to_string())
}

#[tauri::command]
async fn read_local_library(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let root = get_library_root(&app)?;
    let sources = [root.join("models"), root.clone(), root.join("Prateleira 3D"), root.join("Modelos")];
    let mut catalog = None;
    for source in [&root, &sources[2], &sources[3]] {
        let path = source.join("config.json");
        if path.is_file() {
            catalog = Some(fs::read_to_string(path).map_err(|e| e.to_string())?);
            break;
        }
    }
    let mut files = Vec::new();
    for source in sources {
        if !source.is_dir() { continue; }
        for entry in fs::read_dir(source).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            if !entry.file_type().map_err(|e| e.to_string())?.is_file() { continue; }
            let extension = entry.path().extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
            if matches!(extension.as_str(), "glb" | "gltf") || entry.file_name().to_string_lossy().ends_with(".thumb.png") {
                files.push(serde_json::json!({ "name": entry.file_name().to_string_lossy(), "bytes": fs::read(entry.path()).map_err(|e| e.to_string())? }));
            }
        }
    }
    Ok(serde_json::json!({ "catalog": catalog, "files": files }))
}

#[tauri::command]
async fn delete_local_model(app: tauri::AppHandle, file_name: String) -> Result<(), String> {
    if !is_local_model_asset_name(&file_name) {
        return Err("Nome de arquivo do modelo inválido".into());
    }
    let root = get_library_root(&app)?;
    for source in [root.join("models"), root.clone(), root.join("Prateleira 3D"), root.join("Modelos")] {
        match fs::remove_file(source.join(&file_name)) {
            Ok(()) => (),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(())
}

#[tauri::command]
async fn get_system_models_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = get_app_models_directory(&app)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
async fn get_system_models_storage(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let dir = get_app_models_directory(&app)?;
    let mut size_bytes: u64 = 0;
    let mut model_count: u64 = 0;
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if !entry.file_type().map_err(|e| e.to_string())?.is_file() { continue; }
        size_bytes += entry.metadata().map_err(|e| e.to_string())?.len();
        let extension = entry.path().extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
        if matches!(extension.as_str(), "glb" | "gltf") { model_count += 1; }
    }
    Ok(serde_json::json!({ "path": get_library_root(&app)?.to_string_lossy(), "sizeBytes": size_bytes, "modelCount": model_count }))
}

#[tauri::command]
async fn save_system_catalog(app: tauri::AppHandle, content: String) -> Result<(), String> {
    let dir = get_library_root(&app)?;
    // Use a sibling temporary file so a partial write never replaces the catalog.
    let temporary = dir.join("config.json.tmp");
    fs::write(&temporary, content).map_err(|e| e.to_string())?;
    fs::rename(&temporary, dir.join("config.json")).map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_system_models_dir(app: tauri::AppHandle) -> Result<(), String> {
    let dir = get_app_models_directory(&app)?;
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn process_import_file(
    app: tauri::AppHandle,
    source_path: String,
    move_to_system_folder: bool,
) -> Result<ImportedFileInfo, String> {
    let src = Path::new(&source_path);
    if !src.exists() {
        return Err(format!("Arquivo não encontrado: {}", source_path));
    }

    let file_name = src
        .file_name()
        .ok_or_else(|| "Nome de arquivo inválido".to_string())?
        .to_string_lossy()
        .to_string();

    let bytes = fs::read(src).map_err(|e| format!("Erro ao ler arquivo: {}", e))?;

    let mut final_path = source_path.clone();
    let mut moved = false;

    if move_to_system_folder {
        let dest_dir = get_app_models_directory(&app)?;
        let mut dest_path = dest_dir.join(&file_name);

        // Avoid overwriting existing files by appending a counter if needed
        if dest_path.exists() && dest_path != src {
            let stem = Path::new(&file_name)
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "modelo".to_string());
            let ext = Path::new(&file_name)
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy()))
                .unwrap_or_default();

            let mut count = 1;
            while dest_path.exists() {
                dest_path = dest_dir.join(format!("{} ({}){}", stem, count, ext));
                count += 1;
            }
        }

        if src != dest_path {
            // Attempt rename (move), fallback to copy + delete if crossing drives/volumes
            if fs::rename(src, &dest_path).is_err() {
                fs::copy(src, &dest_path).map_err(|e| format!("Erro ao copiar arquivo: {}", e))?;
                let _ = fs::remove_file(src);
            }
            final_path = dest_path.to_string_lossy().to_string();
            moved = true;
        }
    }

    Ok(ImportedFileInfo {
        name: file_name,
        original_path: source_path,
        final_path,
        moved,
        bytes,
    })
}

#[tauri::command]
async fn delete_system_model_file(app: tauri::AppHandle, file_path: String) -> Result<(), String> {
    let directory = get_app_models_directory(&app)?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let path = Path::new(&file_path);
    let parent = path.parent().ok_or("Caminho de modelo inválido")?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let extension = path.extension().and_then(|ext| ext.to_str()).unwrap_or("").to_ascii_lowercase();
    let legacy_directory = app.path().document_dir().or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?.join("Prateleira 3D").join("Modelos").canonicalize().ok();
    if (parent != directory && legacy_directory.as_ref() != Some(&parent)) || !matches!(extension.as_str(), "glb" | "gltf") {
        return Err("O arquivo não pertence à pasta de modelos do aplicativo".into());
    }
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("Erro ao excluir cópia local: {}", error)),
    }
}

#[tauri::command]
async fn save_bytes_to_system_folder(
    app: tauri::AppHandle,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let dest_dir = get_app_models_directory(&app)?;
    let mut dest_path = dest_dir.join(&file_name);

    if dest_path.exists() {
        let stem = Path::new(&file_name)
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "modelo".to_string());
        let ext = Path::new(&file_name)
            .extension()
            .map(|e| format!(".{}", e.to_string_lossy()))
            .unwrap_or_default();

        let mut count = 1;
        while dest_path.exists() {
            dest_path = dest_dir.join(format!("{} ({}){}", stem, count, ext));
            count += 1;
        }
    }

    fs::write(&dest_path, bytes).map_err(|e| format!("Erro ao salvar no sistema: {}", e))?;
    Ok(dest_path.to_string_lossy().to_string())
}

#[tauri::command]
async fn open_desktop_pet(app: tauri::AppHandle, model_id: String) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("desktop-pet") {
        let _ = existing.close();
    }

    let url_str = format!("index.html?mode=pet&modelId={}", model_id);
    let url = tauri::WebviewUrl::App(url_str.into());

    tauri::WebviewWindowBuilder::new(&app, "desktop-pet", url)
        .title("Desktop Pet 3D")
        .inner_size(340.0, 340.0)
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .shadow(false)
        .resizable(true)
        .build()
        .map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
async fn focus_main_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            open_desktop_pet,
            focus_main_window,
            get_local_library_root,
            set_local_library_root,
            write_local_model,
            read_local_library,
            delete_local_model,
            get_system_models_dir,
            get_system_models_storage,
            save_system_catalog,
            open_system_models_dir,
            process_import_file,
            save_bytes_to_system_folder,
            delete_system_model_file
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
