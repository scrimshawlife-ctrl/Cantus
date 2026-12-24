//! Raw, dependency-free WebAssembly ABI for Cantus kernels.
//!
//! All `unsafe` in the Rust workspace is confined to the allocator and the
//! caller-owned input slice in this adapter. Kernel arithmetic and ZIP output
//! validation live in `cantus-core`.

use cantus_core::{create_zip, ZipEntry};
use std::alloc::{alloc, dealloc, Layout};
use std::cell::RefCell;

pub const ABI_VERSION: u32 = 1;
const STATUS_OK: i32 = 0;
const STATUS_BAD_ARGUMENT: i32 = -1;
const STATUS_BAD_FORMAT: i32 = -2;
const STATUS_CORE_ERROR: i32 = -3;
const STATUS_LAST_PTR: u32 = 0;

thread_local! {
    /// Owns the most recently produced result until the next call. The JS
    /// adapter copies it synchronously before invoking another kernel.
    static LAST_RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn fail(status: i32) -> i32 {
    LAST_RESULT.with(|cell| cell.borrow_mut().clear());
    status
}

/// Allocate `len` bytes in the instance's linear memory. Returns zero on an
/// invalid size or allocation failure.
#[no_mangle]
pub extern "C" fn cantus_alloc(len: u32) -> u32 {
    let Ok(size) = usize::try_from(len) else { return 0 };
    if size == 0 || size > isize::MAX as usize {
        return 0;
    }
    let Ok(layout) = Layout::from_size_align(size, 1) else { return 0 };
    // SAFETY: layout has non-zero size; the returned allocation is released
    // only through `cantus_free` with the same length.
    let ptr = unsafe { alloc(layout) };
    if ptr.is_null() {
        0
    } else {
        ptr as u32
    }
}

/// Release a buffer previously returned by `cantus_alloc`.
#[no_mangle]
pub extern "C" fn cantus_free(ptr: u32, len: u32) {
    if ptr == 0 {
        return;
    }
    let Ok(size) = usize::try_from(len) else { return };
    if size == 0 || size > isize::MAX as usize {
        return;
    }
    let Ok(layout) = Layout::from_size_align(size, 1) else { return };
    // SAFETY: callers only pass pointers returned by `cantus_alloc` with the
    // originating length, once. Invalid caller pointers are an ABI misuse.
    unsafe { dealloc(ptr as *mut u8, layout) };
}

#[no_mangle]
pub extern "C" fn cantus_abi_version() -> u32 {
    ABI_VERSION
}

fn read_u32(input: &[u8], cursor: &mut usize) -> Option<u32> {
    let end = cursor.checked_add(4)?;
    let bytes = input.get(*cursor..end)?;
    *cursor = end;
    Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

/// Packed input format (little-endian):
///   u32 entry_count
///   repeat entry_count times:
///     u32 name_byte_len, u32 data_byte_len, name UTF-8 bytes, data bytes
///
/// Returns status zero on success. The result is then available through
/// `cantus_last_ptr`/`cantus_last_len` until the next kernel call.
#[no_mangle]
pub extern "C" fn cantus_zip_create(ptr: u32, len: u32, level: u32) -> i32 {
    if level > 10 {
        return fail(STATUS_BAD_ARGUMENT);
    }
    let Ok(len) = usize::try_from(len) else { return fail(STATUS_BAD_ARGUMENT) };
    if ptr == 0 || len == 0 {
        return fail(STATUS_BAD_ARGUMENT);
    }
    // SAFETY: the JS adapter allocates `[ptr, ptr + len)` in this instance
    // with `cantus_alloc`, fills it, and keeps it alive for the entire call.
    let input = unsafe { std::slice::from_raw_parts(ptr as *const u8, len) };
    let mut cursor = 0usize;
    let Some(count) = read_u32(input, &mut cursor) else { return fail(STATUS_BAD_FORMAT) };
    let Ok(count) = usize::try_from(count) else { return fail(STATUS_BAD_FORMAT) };
    if count > 4096 {
        return fail(STATUS_CORE_ERROR);
    }
    let mut ranges = Vec::with_capacity(count);
    for _ in 0..count {
        let (Some(name_len), Some(data_len)) = (read_u32(input, &mut cursor), read_u32(input, &mut cursor))
        else {
            return fail(STATUS_BAD_FORMAT);
        };
        let (Ok(name_len), Ok(data_len)) = (usize::try_from(name_len), usize::try_from(data_len)) else {
            return fail(STATUS_BAD_FORMAT);
        };
        let Some(name_end) = cursor.checked_add(name_len) else { return fail(STATUS_BAD_FORMAT) };
        let Some(data_end) = name_end.checked_add(data_len) else { return fail(STATUS_BAD_FORMAT) };
        if data_end > input.len() {
            return fail(STATUS_BAD_FORMAT);
        }
        let Ok(name) = std::str::from_utf8(&input[cursor..name_end]) else { return fail(STATUS_CORE_ERROR) };
        ranges.push((name, &input[name_end..data_end]));
        cursor = data_end;
    }
    if cursor != input.len() {
        return fail(STATUS_BAD_FORMAT);
    }
    let entries: Vec<ZipEntry<'_>> = ranges
        .into_iter()
        .map(|(name, data)| ZipEntry { name, data })
        .collect();
    match create_zip(&entries, level) {
        Ok(bytes) => {
            LAST_RESULT.with(|cell| *cell.borrow_mut() = bytes);
            STATUS_OK
        }
        Err(_) => fail(STATUS_CORE_ERROR),
    }
}

#[no_mangle]
pub extern "C" fn cantus_last_ptr() -> u32 {
    LAST_RESULT.with(|cell| {
        let bytes = cell.borrow();
        if bytes.is_empty() || bytes.len() > u32::MAX as usize || (bytes.as_ptr() as usize) > u32::MAX as usize {
            STATUS_LAST_PTR
        } else {
            bytes.as_ptr() as u32
        }
    })
}

#[no_mangle]
pub extern "C" fn cantus_last_len() -> u32 {
    LAST_RESULT.with(|cell| u32::try_from(cell.borrow().len()).unwrap_or(0))
}
