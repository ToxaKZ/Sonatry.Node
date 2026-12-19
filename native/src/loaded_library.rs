use libloading::Library;
use napi::{Error, Result, Status};
use std::collections::HashMap;
use std::ffi::{CStr, CString, c_char};
use std::sync::{Arc, Mutex, OnceLock};

type Call = unsafe extern "C" fn(*const c_char) -> *mut c_char;
type Free = unsafe extern "C" fn(*mut c_char);
pub type CoreWrite = unsafe extern "C" fn(
    u64,
    *const c_char,
    *const c_char,
    u64,
    u32,
    u16,
    *const f32,
    usize,
) -> *mut c_char;
pub type DataAppend = unsafe extern "C" fn(*const c_char, *const u8, usize) -> *mut c_char;
pub type DataRead = unsafe extern "C" fn(*const c_char, *mut u8, usize) -> *mut c_char;
pub type CoreRead = unsafe extern "C" fn(u64, *const c_char, *mut f32, usize) -> *mut c_char;
type LibraryCache = Mutex<HashMap<(String, String), Arc<LoadedLibrary>>>;

pub struct LoadedLibrary {
    _library: Library,
    call: Call,
    free: Free,
    pub core_write: Option<CoreWrite>,
    pub core_read: Option<CoreRead>,
    pub data_append: Option<DataAppend>,
    pub data_read: Option<DataRead>,
}

impl LoadedLibrary {
    pub fn load(path: String, kind: String) -> Result<Arc<Self>> {
        static LIBRARIES: OnceLock<LibraryCache> = OnceLock::new();
        if kind != "core" && kind != "data" {
            return Err(Error::new(
                Status::InvalidArg,
                "Unknown Sonatry library kind",
            ));
        }
        let key = (path.clone(), kind.clone());
        let mut libraries = LIBRARIES
            .get_or_init(|| Mutex::new(HashMap::new()))
            .lock()
            .map_err(|_| {
                Error::new(
                    Status::GenericFailure,
                    "Native library registry is unavailable",
                )
            })?;
        if let Some(library) = libraries.get(&key) {
            return Ok(library.clone());
        }
        // Native sessions may outlive a collected JS wrapper, so loaded libraries remain pinned.
        // SAFETY: Configured libraries are trusted ABI implementations; cached handles pin symbols.
        let loaded = unsafe {
            let library = Library::new(path).map_err(native_error)?;
            let version = library
                .get::<unsafe extern "C" fn() -> u32>(
                    format!("sonatry_{kind}_abi_version\0").as_bytes(),
                )
                .map_err(native_error)?;
            if version() != 1 {
                return Err(Error::new(
                    Status::InvalidArg,
                    "Unsupported Sonatry native ABI; expected version 1",
                ));
            }
            let call = *library
                .get::<Call>(format!("sonatry_{kind}_call\0").as_bytes())
                .map_err(native_error)?;
            let free = *library
                .get::<Free>(format!("sonatry_{kind}_free\0").as_bytes())
                .map_err(native_error)?;
            let core_write = if kind == "core" {
                library
                    .get::<CoreWrite>(b"sonatry_core_write_audio\0")
                    .ok()
                    .map(|f| *f)
            } else {
                None
            };
            let data_append = if kind == "data" {
                library
                    .get::<DataAppend>(b"sonatry_data_audio_append\0")
                    .ok()
                    .map(|f| *f)
            } else {
                None
            };
            let core_read = if kind == "core" {
                library
                    .get::<CoreRead>(b"sonatry_core_read_audio\0")
                    .ok()
                    .map(|f| *f)
            } else {
                None
            };
            let data_read = if kind == "data" {
                library
                    .get::<DataRead>(b"sonatry_data_audio_read\0")
                    .ok()
                    .map(|f| *f)
            } else {
                None
            };
            Arc::new(Self {
                _library: library,
                call,
                free,
                core_write,
                core_read,
                data_append,
                data_read,
            })
        };
        libraries.insert(key, loaded.clone());
        Ok(loaded)
    }

    pub fn call(&self, request: String) -> Result<String> {
        let request = request_string(request)?;
        // SAFETY: The ABI borrows this live CString and returns a response owned by this library.
        unsafe { self.take_response((self.call)(request.as_ptr())) }
    }

    /// Copies a native JSON response and releases it, including invalid UTF-8 responses.
    ///
    /// # Safety
    /// A non-null response must be a valid NUL-terminated allocation from this library.
    pub unsafe fn take_response(&self, response: *mut c_char) -> Result<String> {
        if response.is_null() {
            return Err(Error::new(
                Status::GenericFailure,
                "Sonatry returned a null response",
            ));
        }
        // SAFETY: The caller guarantees the allocation and terminator; null was rejected above.
        let result = unsafe { CStr::from_ptr(response) }
            .to_str()
            .map(str::to_owned);
        // SAFETY: The string has been copied and is freed exactly once by its owning library.
        unsafe { (self.free)(response) };
        result.map_err(|_| Error::new(Status::GenericFailure, "Sonatry returned invalid UTF-8"))
    }
}

pub fn request_string(request: String) -> Result<CString> {
    if request.len() > 8_388_608 {
        return Err(Error::new(
            Status::InvalidArg,
            "Native request exceeds 8 MiB",
        ));
    }
    CString::new(request)
        .map_err(|_| Error::new(Status::InvalidArg, "Native request contains a null byte"))
}

fn native_error(error: libloading::Error) -> Error {
    Error::new(
        Status::GenericFailure,
        format!("Cannot load Sonatry native library: {error}"),
    )
}
