use crate::{
    Result,
    assist::Mode,
    desktop::{DesktopManager, WindowEntry},
    native,
};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use windows::{
    Win32::{
        Storage::FileSystem::MoveFileW,
        UI::{
            Input::KeyboardAndMouse::{
                MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, RegisterHotKey, UnregisterHotKey,
            },
            WindowsAndMessaging::{
                GetMessageW, MB_ICONERROR, MB_SETFOREGROUND, MSG, MessageBoxW, WM_HOTKEY,
            },
        },
    },
    core::HSTRING,
};

const WORKBOOK: &[u8] = include_bytes!("../../assets/demo/penjualan.xlsx");
const TEMP_CONTENT: &[u8] = b"Kaji disposable demo file.\r\n";
const EXCEL_CHART: &str = include_str!("demo_excel.ps1");
const HIDE: u32 = 0x08000000;

pub(crate) fn hotkeys(run: impl Fn(Mode) + Send + 'static) -> Result<()> {
    let (ready, registered) = mpsc::sync_channel(1);
    thread::Builder::new()
        .name("kaji-demo-hotkeys".into())
        .spawn(move || {
            let keys = [
                (b'P', Mode::Guide),
                (b'L', Mode::Assist),
                (b'M', Mode::Agent),
            ];
            let modifiers = MOD_CONTROL | MOD_ALT | MOD_NOREPEAT;
            let mut unavailable = Vec::new();
            for (key, _) in keys {
                if let Err(error) =
                    unsafe { RegisterHotKey(None, i32::from(key), modifiers, u32::from(key)) }
                {
                    unavailable.push(format!("Ctrl+Alt+{}: {error}", char::from(key)));
                }
            }
            let _ = ready.send(if unavailable.is_empty() {
                Ok(())
            } else {
                Err(format!(
                    "Windows could not register these demo shortcuts:\n{}",
                    unavailable.join("\n")
                ))
            });
            let mut msg = MSG::default();
            while unsafe { GetMessageW(&mut msg, None, 0, 0) }.0 > 0 {
                if msg.message == WM_HOTKEY
                    && let Some((_, mode)) = keys
                        .into_iter()
                        .find(|(key, _)| usize::from(*key) == msg.wParam.0)
                {
                    run(mode);
                }
            }
            for (key, _) in keys {
                let _ = unsafe { UnregisterHotKey(None, i32::from(key)) };
            }
        })
        .map_err(|e| e.to_string())?;
    registered
        .recv_timeout(Duration::from_secs(3))
        .map_err(|e| e.to_string())?
}

pub(crate) fn show_error(message: &str) {
    unsafe {
        MessageBoxW(
            None,
            &HSTRING::from(message),
            windows::core::w!("Kaji Demo"),
            MB_ICONERROR | MB_SETFOREGROUND,
        );
    }
}

pub(crate) fn prepare_excel(root: &Path) -> Result<PathBuf> {
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let path = root.join("Penjualan Kaji.xlsx");
    match OpenOptions::new().write(true).create_new(true).open(&path) {
        Ok(mut file) => file.write_all(WORKBOOK).map_err(|e| e.to_string())?,
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => (),
        Err(error) => return Err(error.to_string()),
    }
    Ok(path)
}

pub(crate) fn foreground_excel(
    desktop: &DesktopManager,
    path: &Path,
    authorize: impl Fn() -> Result<()>,
) -> Result<WindowEntry> {
    let title = path
        .file_stem()
        .and_then(|name| name.to_str())
        .ok_or("invalid Excel demo path")?;
    let find = || {
        desktop.list_windows().ok()?.into_iter().find(|entry| {
            entry.application.eq_ignore_ascii_case("excel.exe")
                && entry.title.starts_with(title)
                && !entry.title.to_ascii_lowercase().contains(".csv")
        })
    };
    if let Some(entry) = find()
        && let Ok(entry) = desktop.switch_window(&entry.id)
    {
        return Ok(entry);
    } else {
        authorize()?;
        Command::new("explorer.exe")
            .arg(path)
            .creation_flags(HIDE)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
        authorize()?;
        if let Some(entry) = find()
            && let Ok(entry) = desktop.switch_window(&entry.id)
        {
            return Ok(entry);
        }
        thread::sleep(Duration::from_millis(150));
    }
    Err("Excel did not open the demo workbook".into())
}

pub(crate) fn create_chart(path: &Path, authorize: impl Fn() -> Result<()>) -> Result<()> {
    authorize()?;
    let mut child = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", EXCEL_CHART])
        .env("KAJI_DEMO_WORKBOOK", path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(HIDE)
        .spawn()
        .map_err(|e| e.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(12);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(status)) => {
                return Err(format!("Excel could not verify the bar chart ({status})"));
            }
            Ok(None) => (),
            Err(error) => return Err(error.to_string()),
        }
        if Instant::now() >= deadline || authorize().is_err() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Excel chart action was interrupted".into());
        }
        thread::sleep(Duration::from_millis(40));
    }
}

#[derive(Clone)]
pub(crate) struct FolderRun {
    root: PathBuf,
    canonical_root: PathBuf,
}

impl FolderRun {
    pub(crate) fn prepare(base: &Path) -> Result<Self> {
        fs::create_dir_all(base).map_err(|e| e.to_string())?;
        let dir = tempfile::Builder::new()
            .prefix("Demo Arsip ")
            .tempdir_in(base)
            .map_err(|e| e.to_string())?;
        fs::write(dir.path().join("Laporan.pdf"), demo_pdf()).map_err(|e| e.to_string())?;
        fs::write(dir.path().join("cache.tmp"), TEMP_CONTENT).map_err(|e| e.to_string())?;
        fs::create_dir(dir.path().join("Arsip")).map_err(|e| e.to_string())?;
        let canonical_root = dir.path().canonicalize().map_err(|e| e.to_string())?;
        Ok(Self {
            root: dir.keep(),
            canonical_root,
        })
    }

    pub(crate) fn foreground(
        &self,
        desktop: &DesktopManager,
        authorize: impl Fn() -> Result<()>,
    ) -> Result<()> {
        authorize()?;
        let name = self
            .root
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or("invalid demo folder")?;
        let switch = || {
            desktop
                .list_windows()?
                .into_iter()
                .find(|entry| {
                    entry.application.eq_ignore_ascii_case("explorer.exe")
                        && entry.title.contains(name)
                })
                .ok_or_else(|| "the demo folder is not in File Explorer".to_string())
                .and_then(|entry| desktop.switch_window(&entry.id).map(|_| ()))
        };
        if switch().is_ok() {
            return Ok(());
        }
        Command::new("explorer.exe")
            .arg(&self.root)
            .creation_flags(HIDE)
            .spawn()
            .map_err(|e| e.to_string())?;
        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline {
            authorize()?;
            if switch().is_ok() {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(100));
        }
        Err("File Explorer did not open the demo folder".into())
    }

    pub(crate) fn archive_pdf(&self) -> Result<()> {
        let source = self.root.join("Laporan.pdf");
        let output = self.root.join("Arsip/Laporan.pdf");
        unsafe {
            MoveFileW(
                &HSTRING::from(source.as_os_str()),
                &HSTRING::from(output.as_os_str()),
            )
        }
        .map_err(|e| e.to_string())?;
        if source.exists() || !output.is_file() {
            return Err("could not verify the archived PDF".into());
        }
        Ok(())
    }

    pub(crate) fn delete_approved(&self) -> Result<()> {
        native::interactive_desktop()?;
        let file = self.root.join("cache.tmp");
        let properties = fs::symlink_metadata(&file).map_err(|e| e.to_string())?;
        if !properties.is_file()
            || properties.len() != TEMP_CONTENT.len() as u64
            || file.canonicalize().map_err(|e| e.to_string())?
                != self.canonical_root.join("cache.tmp")
            || fs::read(&file).map_err(|e| e.to_string())? != TEMP_CONTENT
        {
            return Err("cache.tmp changed. Run the demo again for a new approval.".into());
        }
        fs::remove_file(&file).map_err(|e| e.to_string())?;
        if file.exists() {
            return Err("cache.tmp is still present".into());
        }
        Ok(())
    }
}

fn demo_pdf() -> Vec<u8> {
    let mut pdf = b"%PDF-1.4\n".to_vec();
    let stream = "BT /F1 18 Tf 72 720 Td (Laporan penjualan) Tj ET\n";
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".into(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".into(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>".into(),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".into(),
        format!("<< /Length {} >>\nstream\n{stream}endstream", stream.len()),
    ];
    let mut offsets = Vec::new();
    for (index, object) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        let _ = writeln!(pdf, "{} 0 obj\n{}\nendobj", index + 1, object);
    }
    let xref = pdf.len();
    let _ = writeln!(pdf, "xref\n0 6\n0000000000 65535 f ");
    for offset in offsets {
        let _ = writeln!(pdf, "{offset:010} 00000 n ");
    }
    let _ = writeln!(
        pdf,
        "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF"
    );
    pdf
}
