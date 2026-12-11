use anyhow::{bail, Context, Result};
use std::io::Read;
use zeroize::Zeroizing;

pub const MAX_PAYLOAD: usize = 1 << 30;
const MAX_NAME: usize = 255;
const LEVEL: i32 = 9;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    File = 0,
    Text = 1,
}

pub struct Unpacked {
    pub kind: Kind,
    pub name: Option<String>,
    pub data: Zeroizing<Vec<u8>>,
}

pub fn pack(kind: Kind, name: &str, data: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    if data.len() > MAX_PAYLOAD {
        bail!("The payload is larger than 1 GiB, which no carrier can hold.");
    }
    let mut name = name.as_bytes();
    while name.len() > MAX_NAME {
        let mut cut = MAX_NAME;
        while !std::str::from_utf8(&name[..cut]).is_ok() {
            cut -= 1;
        }
        name = &name[..cut];
    }
    let mut out = Zeroizing::new(Vec::with_capacity(3 + name.len() + data.len()));
    out.push(kind as u8);
    out.extend_from_slice(&(name.len() as u16).to_le_bytes());
    out.extend_from_slice(name);
    out.extend_from_slice(data);
    Ok(out)
}

pub fn unpack(packed: &[u8]) -> Result<Unpacked> {
    if packed.len() < 3 {
        bail!("The hidden payload is cut short.");
    }
    let kind = match packed[0] {
        0 => Kind::File,
        1 => Kind::Text,
        other => bail!("The hidden payload has an unknown type ({other})."),
    };
    let name_len = u16::from_le_bytes([packed[1], packed[2]]) as usize;
    if 3 + name_len > packed.len() {
        bail!("The hidden payload is cut short.");
    }
    let name = std::str::from_utf8(&packed[3..3 + name_len]).ok().filter(|n| !n.is_empty()).map(sanitize_name);
    Ok(Unpacked { kind, name, data: Zeroizing::new(packed[3 + name_len..].to_vec()) })
}

fn sanitize_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let clean: String = base.chars().filter(|c| !c.is_control()).collect();
    match clean.trim() {
        "" | "." | ".." => "payload".into(),
        t => t.to_string(),
    }
}

pub fn compress(data: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    Ok(Zeroizing::new(zstd::bulk::compress(data, LEVEL).context("Compressing the payload failed")?))
}

pub fn decompress(data: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let decoder = zstd::stream::read::Decoder::new(data).context("The hidden payload is not valid zstd data")?;
    let mut out = Zeroizing::new(Vec::new());
    let read = decoder.take(MAX_PAYLOAD as u64 + 1).read_to_end(&mut out).context("The hidden payload could not be decompressed")?;
    if read > MAX_PAYLOAD {
        bail!("The hidden payload unpacks to more than 1 GiB, so it was not opened.");
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pack_unpack_roundtrip() {
        let packed = pack(Kind::File, "report.pdf", b"%PDF-1.7").unwrap();
        let u = unpack(&packed).unwrap();
        assert_eq!(u.kind, Kind::File);
        assert_eq!(u.name.as_deref(), Some("report.pdf"));
        assert_eq!(u.data.as_slice(), b"%PDF-1.7");
        let text = unpack(&pack(Kind::Text, "", "hi".as_bytes()).unwrap()).unwrap();
        assert_eq!((text.kind, text.name), (Kind::Text, None));
    }

    #[test]
    fn names_cannot_escape_the_folder() {
        let u = unpack(&pack(Kind::File, "../../etc/passwd", b"x").unwrap()).unwrap();
        assert_eq!(u.name.as_deref(), Some("passwd"));
        let u = unpack(&pack(Kind::File, "..", b"x").unwrap()).unwrap();
        assert_eq!(u.name.as_deref(), Some("payload"));
        let long = "é".repeat(400);
        let u = unpack(&pack(Kind::File, &long, b"x").unwrap()).unwrap();
        assert!(u.name.unwrap().len() <= MAX_NAME);
    }

    #[test]
    fn compression_roundtrip_and_cap() {
        let data = vec![b'a'; 100_000];
        let c = compress(&data).unwrap();
        assert!(c.len() < 1000);
        assert_eq!(decompress(&c).unwrap().as_slice(), data.as_slice());
        assert!(decompress(b"not zstd at all").is_err());
    }
}
