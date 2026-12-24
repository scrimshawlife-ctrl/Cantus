//! Pure, safe Rust kernels intended to run both natively and in WebAssembly.
//!
//! The first kernel is a small deterministic ZIP writer. Its deflate stream is
//! produced by `miniz_oxide`; the ZIP container itself is written here so the
//! JavaScript adapter has one coarse `bytes in -> bytes out` boundary.

use miniz_oxide::deflate::compress_to_vec;
use std::fmt;

/// One file in a ZIP archive. Names are UTF-8 and paths are stored verbatim.
#[derive(Clone, Copy)]
pub struct ZipEntry<'a> {
    pub name: &'a str,
    pub data: &'a [u8],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ZipError {
    TooManyEntries,
    InvalidName,
    InvalidCompressionLevel(u32),
    InputTooLarge,
}

impl fmt::Display for ZipError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ZipError::TooManyEntries => write!(f, "too many ZIP entries"),
            ZipError::InvalidName => write!(f, "ZIP entry names must be non-empty UTF-8"),
            ZipError::InvalidCompressionLevel(level) => {
                write!(f, "unsupported deflate level {level}")
            }
            ZipError::InputTooLarge => write!(f, "ZIP input or output exceeds format limits"),
        }
    }
}

impl std::error::Error for ZipError {}

const LOCAL_FILE_HEADER: u32 = 0x0403_4b50;
const CENTRAL_DIRECTORY_HEADER: u32 = 0x0201_4b50;
const END_OF_CENTRAL_DIRECTORY: u32 = 0x0605_4b50;
const METHOD_STORED: u16 = 0;
const METHOD_DEFLATE: u16 = 8;
const UTF8_FLAG: u16 = 0x0800;
const VERSION: u16 = 20;
const MAX_ENTRIES: usize = 4096;
const MAX_LEVEL: u32 = 10;

/// A fixed valid DOS timestamp for 1980-01-01 00:00:00. Keeping archive
/// metadata deterministic makes repeated exports of the same revision
/// byte-identical while the payloads remain unchanged.
const DOS_TIME: u16 = 0;
const DOS_DATE: u16 = 0x0021;

const fn crc32_table() -> [u32; 256] {
    let mut table = [0u32; 256];
    let mut n = 0;
    while n < 256 {
        let mut c = n as u32;
        let mut bit = 0;
        while bit < 8 {
            c = if c & 1 != 0 {
                0xedb8_8320 ^ (c >> 1)
            } else {
                c >> 1
            };
            bit += 1;
        }
        table[n] = c;
        n += 1;
    }
    table
}

const CRC32_TABLE: [u32; 256] = crc32_table();

/// Standard IEEE CRC-32 used by ZIP.
pub fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for &byte in bytes {
        let index = ((crc ^ u32::from(byte)) & 0xff) as usize;
        crc = CRC32_TABLE[index] ^ (crc >> 8);
    }
    !crc
}

fn push_u16(out: &mut Vec<u8>, value: u16) {
    out.extend_from_slice(&value.to_le_bytes());
}

fn push_u32(out: &mut Vec<u8>, value: u32) {
    out.extend_from_slice(&value.to_le_bytes());
}

#[derive(Clone, Copy)]
struct CentralRecord<'a> {
    name: &'a [u8],
    method: u16,
    crc: u32,
    compressed_size: u32,
    uncompressed_size: u32,
    local_offset: u32,
}

/// Build a standard ZIP archive from entries in their supplied order.
///
/// Each file is compressed independently with raw DEFLATE. If compression
/// would make a file larger, that file is stored without compression. CRC-32
/// and all size fields describe the original or compressed bytes exactly.
pub fn create_zip(entries: &[ZipEntry<'_>], level: u32) -> Result<Vec<u8>, ZipError> {
    if entries.len() > MAX_ENTRIES {
        return Err(ZipError::TooManyEntries);
    }
    if level > MAX_LEVEL {
        return Err(ZipError::InvalidCompressionLevel(level));
    }

    let mut output = Vec::new();
    let mut central = Vec::with_capacity(entries.len());

    for entry in entries {
        if entry.name.is_empty() || entry.name.len() > u16::MAX as usize {
            return Err(ZipError::InvalidName);
        }
        if entry.name.as_bytes().contains(&0) {
            return Err(ZipError::InvalidName);
        }
        if entry.data.len() > u32::MAX as usize {
            return Err(ZipError::InputTooLarge);
        }
        let local_offset = u32::try_from(output.len()).map_err(|_| ZipError::InputTooLarge)?;
        let name = entry.name.as_bytes();
        let crc = crc32(entry.data);
        let compressed = if entry.data.is_empty() {
            Vec::new()
        } else {
            compress_to_vec(entry.data, level as u8)
        };
        let (method, payload): (u16, &[u8]) = if compressed.is_empty() || compressed.len() >= entry.data.len() {
            (METHOD_STORED, entry.data)
        } else {
            (METHOD_DEFLATE, compressed.as_slice())
        };
        let compressed_size = u32::try_from(payload.len()).map_err(|_| ZipError::InputTooLarge)?;
        let uncompressed_size = entry.data.len() as u32;

        push_u32(&mut output, LOCAL_FILE_HEADER);
        push_u16(&mut output, VERSION);
        push_u16(&mut output, UTF8_FLAG);
        push_u16(&mut output, method);
        push_u16(&mut output, DOS_TIME);
        push_u16(&mut output, DOS_DATE);
        push_u32(&mut output, crc);
        push_u32(&mut output, compressed_size);
        push_u32(&mut output, uncompressed_size);
        push_u16(&mut output, name.len() as u16);
        push_u16(&mut output, 0); // extra field length
        output.extend_from_slice(name);
        output.extend_from_slice(payload);

        central.push(CentralRecord {
            name,
            method,
            crc,
            compressed_size,
            uncompressed_size,
            local_offset,
        });
    }

    let central_offset = u32::try_from(output.len()).map_err(|_| ZipError::InputTooLarge)?;
    for record in &central {
        push_u32(&mut output, CENTRAL_DIRECTORY_HEADER);
        push_u16(&mut output, VERSION); // version made by: MS-DOS attribute compatibility
        push_u16(&mut output, VERSION); // version needed to extract
        push_u16(&mut output, UTF8_FLAG);
        push_u16(&mut output, record.method);
        push_u16(&mut output, DOS_TIME);
        push_u16(&mut output, DOS_DATE);
        push_u32(&mut output, record.crc);
        push_u32(&mut output, record.compressed_size);
        push_u32(&mut output, record.uncompressed_size);
        push_u16(&mut output, record.name.len() as u16);
        push_u16(&mut output, 0); // extra field length
        push_u16(&mut output, 0); // file comment length
        push_u16(&mut output, 0); // disk number start
        push_u16(&mut output, 0); // internal attributes
        push_u32(&mut output, 0); // external attributes
        push_u32(&mut output, record.local_offset);
        output.extend_from_slice(record.name);
    }
    let central_size = u32::try_from(output.len() - central_offset as usize)
        .map_err(|_| ZipError::InputTooLarge)?;
    let entry_count = u16::try_from(entries.len()).map_err(|_| ZipError::TooManyEntries)?;

    push_u32(&mut output, END_OF_CENTRAL_DIRECTORY);
    push_u16(&mut output, 0); // this disk
    push_u16(&mut output, 0); // central directory start disk
    push_u16(&mut output, entry_count);
    push_u16(&mut output, entry_count);
    push_u32(&mut output, central_size);
    push_u32(&mut output, central_offset);
    push_u16(&mut output, 0); // archive comment length
    u32::try_from(output.len()).map_err(|_| ZipError::InputTooLarge)?;
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use miniz_oxide::inflate::decompress_to_vec;

    fn words(out: &[u8], start: usize) -> u32 {
        u32::from_le_bytes(out[start..start + 4].try_into().unwrap())
    }
    fn half(out: &[u8], start: usize) -> u16 {
        u16::from_le_bytes(out[start..start + 2].try_into().unwrap())
    }

    #[test]
    fn crc32_matches_standard_vector() {
        assert_eq!(crc32(b"123456789"), 0xcbf4_3926);
        assert_eq!(crc32(b""), 0);
    }

    #[test]
    fn round_trips_utf8_names_and_repetitive_data() {
        let names = ["Design.json", "café/Blueprint.svg"];
        let payloads = [vec![b'{'; 4096], b"abcabcabcabcabcabcabcabc".to_vec()];
        let entries: Vec<_> = names
            .iter()
            .zip(payloads.iter())
            .map(|(name, data)| ZipEntry { name, data })
            .collect();
        let bytes = create_zip(&entries, 6).unwrap();
        let mut offset = 0usize;
        for entry in &entries {
            assert_eq!(words(&bytes, offset), LOCAL_FILE_HEADER);
            let flags = half(&bytes, offset + 6);
            assert_eq!(flags, UTF8_FLAG);
            let method = half(&bytes, offset + 8);
            let compressed = words(&bytes, offset + 18) as usize;
            let plain = words(&bytes, offset + 22) as usize;
            let name_len = half(&bytes, offset + 26) as usize;
            let extra_len = half(&bytes, offset + 28) as usize;
            assert_eq!(plain, entry.data.len());
            let name_start = offset + 30;
            assert_eq!(&bytes[name_start..name_start + name_len], entry.name.as_bytes());
            let data_start = name_start + name_len + extra_len;
            let payload = &bytes[data_start..data_start + compressed];
            let decoded = if method == METHOD_DEFLATE {
                decompress_to_vec(payload).unwrap()
            } else {
                assert_eq!(method, METHOD_STORED);
                payload.to_vec()
            };
            assert_eq!(decoded, entry.data);
            assert_eq!(crc32(&decoded), words(&bytes, offset + 14));
            offset = data_start + compressed;
        }
    }

    #[test]
    fn stores_incompressible_or_empty_data() {
        let bytes = create_zip(
            &[
                ZipEntry { name: "empty", data: b"" },
                ZipEntry { name: "tiny", data: b"abc" },
            ],
            6,
        )
        .unwrap();
        assert_eq!(half(&bytes, 8), METHOD_STORED);
    }

    #[test]
    fn rejects_invalid_inputs() {
        assert!(matches!(create_zip(&[], 11), Err(ZipError::InvalidCompressionLevel(11))));
        assert!(matches!(
            create_zip(&[ZipEntry { name: "", data: b"x" }], 6),
            Err(ZipError::InvalidName)
        ));
        let many = vec![ZipEntry { name: "x", data: b"" }; MAX_ENTRIES + 1];
        assert!(matches!(create_zip(&many, 6), Err(ZipError::TooManyEntries)));
    }
}
