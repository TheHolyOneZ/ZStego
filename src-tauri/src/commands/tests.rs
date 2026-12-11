use std::path::{Path, PathBuf};

use image::{DynamicImage, GrayImage, RgbImage, RgbaImage};

use super::analyze::{analyze, audio_diff, pixels, waveform};
use super::decode::{decode, DecodeRequest, Preview};
use super::encode::{encode, EncodeRequest, PayloadSource};
use crate::crypto::CipherId;
use crate::formats::audio::testing::{tone, write_flac};
use crate::formats::{AudioCarrier, Carrier, ImageCarrier};
use crate::stego::{container, legacy, Stage};

fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("zstego-roundtrip-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn quiet(_: Stage) {}

fn noise(w: u32, h: u32) -> RgbImage {
    let mut s = 0x9e37_79b9u32;
    RgbImage::from_fn(w, h, |x, y| {
        s ^= s << 13;
        s ^= s >> 17;
        s ^= s << 5;
        image::Rgb([(x * 3) as u8 ^ (s as u8), (y * 5) as u8, (s >> 16) as u8])
    })
}

fn request(carrier: &Path, output: &Path, payload: PayloadSource, cipher: &str, bits: u8, seed: Option<&str>) -> EncodeRequest {
    EncodeRequest {
        carrier_path: carrier.to_string_lossy().into(),
        output_path: output.to_string_lossy().into(),
        payload,
        cipher: cipher.into(),
        password: "correct horse".into(),
        bits,
        seed: seed.map(String::from),
        algorithm: None,
    }
}

fn reveal(path: &Path, password: &str, seed: Option<&str>) -> anyhow::Result<(super::decode::DecodeResult, Vec<u8>)> {
    let (r, revealed) = decode(
        DecodeRequest { carrier_path: path.to_string_lossy().into(), password: password.into(), seed: seed.map(String::from) },
        &quiet,
    )?;
    Ok((r, revealed.data.to_vec()))
}

#[test]
fn png_file_payload_keeps_its_name() {
    let d = dir("png");
    let carrier = d.join("harbour.png");
    noise(120, 80).save(&carrier).unwrap();
    let secret = d.join("notes.pdf");
    std::fs::write(&secret, b"%PDF-1.7 not really").unwrap();
    let out = d.join("harbour-1.png");
    let res =
        encode(request(&carrier, &out, PayloadSource::File { path: secret.to_string_lossy().into() }, "aes-gcm", 2, None), &quiet).unwrap();
    assert_eq!(res.output_bytes, std::fs::metadata(&out).unwrap().len());
    assert_eq!(res.capacity_bytes, container::capacity(120 * 80 * 3, 2) as u64);
    let (r, data) = reveal(&out, "correct horse", None).unwrap();
    assert_eq!(data, b"%PDF-1.7 not really");
    assert_eq!(r.name.as_deref(), Some("notes.pdf"));
    assert_eq!((r.format_version, r.bits, r.cipher.as_str(), r.kind.as_str()), (2, 2, "aes-gcm", "file"));
    let loaded = image::open(&out).unwrap();
    assert!(!loaded.color().has_alpha(), "an RGB carrier must not gain an alpha channel");
}

#[test]
fn every_depth_and_cipher_with_a_seed_roundtrips() {
    let d = dir("depths");
    let carrier = d.join("c.png");
    noise(64, 64).save(&carrier).unwrap();
    for bits in 1..=4u8 {
        for cipher in ["aes-gcm", "chacha20"] {
            let out = d.join(format!("o{bits}{cipher}.png"));
            let text = format!("depth {bits} with {cipher}");
            encode(request(&carrier, &out, PayloadSource::Text { text: text.clone() }, cipher, bits, Some("  my seed ")), &quiet).unwrap();
            let (r, data) = reveal(&out, "correct horse", Some("my seed")).unwrap();
            assert_eq!(String::from_utf8(data).unwrap(), text);
            assert_eq!(r.kind, "text");
            assert!(matches!(r.preview, Preview::Text { .. }));
            let err = reveal(&out, "correct horse", None).err().unwrap().to_string();
            assert_eq!(err, container::NOT_FOUND);
        }
    }
}

#[test]
fn jpeg_gray_and_bmp_carriers() {
    let d = dir("formats");
    let jpg = d.join("photo.jpg");
    DynamicImage::ImageRgb8(noise(90, 60)).save(&jpg).unwrap();
    let out = d.join("photo.png");
    encode(request(&jpg, &out, PayloadSource::Text { text: "from a jpeg".into() }, "chacha20", 1, None), &quiet).unwrap();
    assert_eq!(reveal(&out, "correct horse", None).unwrap().1, b"from a jpeg");

    let gray = d.join("gray.png");
    GrayImage::from_fn(80, 80, |x, y| image::Luma([(x * y) as u8])).save(&gray).unwrap();
    let out = d.join("gray-1.png");
    encode(request(&gray, &out, PayloadSource::Text { text: "gray".into() }, "aes-gcm", 3, None), &quiet).unwrap();
    assert_eq!(image::open(&out).unwrap().color(), image::ColorType::L8);
    assert_eq!(reveal(&out, "correct horse", None).unwrap().1, b"gray");

    for (name, img) in [
        ("rgb.bmp", DynamicImage::ImageRgb8(noise(70, 70))),
        ("rgba.bmp", DynamicImage::ImageRgba8(RgbaImage::from_fn(70, 70, |x, y| image::Rgba([x as u8, y as u8, 7, 255 - (x as u8)])))),
    ] {
        let src = d.join(name);
        img.save(&src).unwrap();
        let out = d.join(format!("out-{name}"));
        encode(request(&src, &out, PayloadSource::Text { text: name.into() }, "aes-gcm", 2, None), &quiet).unwrap();
        assert_eq!(reveal(&out, "correct horse", None).unwrap().1, name.as_bytes());
    }
}

#[test]
fn alpha_is_never_touched() {
    let d = dir("alpha");
    let src = d.join("a.png");
    RgbaImage::from_fn(50, 50, |x, y| image::Rgba([x as u8, y as u8, 1, (x * 5) as u8])).save(&src).unwrap();
    let out = d.join("b.png");
    encode(request(&src, &out, PayloadSource::Text { text: "x".repeat(500) }, "aes-gcm", 4, None), &quiet).unwrap();
    let a = image::open(&src).unwrap().to_rgba8();
    let b = image::open(&out).unwrap().to_rgba8();
    assert!(a.pixels().zip(b.pixels()).all(|(p, q)| p[3] == q[3]));
    assert!(a.pixels().zip(b.pixels()).any(|(p, q)| p[0] != q[0]));
}

#[test]
fn wav_16_bit_changes_only_low_bits() {
    let d = dir("wav16");
    let src = d.join("voice.wav");
    tone(2, 16, 30_000).save_wav(&src).unwrap();
    for bits in 1..=4u8 {
        let out = d.join(format!("voice-{bits}.wav"));
        let text = "s".repeat(2000);
        encode(request(&src, &out, PayloadSource::Text { text: text.clone() }, "aes-gcm", bits, None), &quiet).unwrap();
        let diff = audio_diff(&src, &out, 64).unwrap();
        assert!(diff.max_change < (1 << bits), "max change {} at {bits} bits", diff.max_change);
        assert!(diff.changed > 0);
        assert_eq!(reveal(&out, "correct horse", None).unwrap().1, text.as_bytes());
    }
}

#[test]
fn wav_24_bit_keeps_its_depth_and_signal() {
    let d = dir("wav24");
    let src = d.join("master.wav");
    let original = tone(2, 24, 20_000);
    original.save_wav(&src).unwrap();
    let out = d.join("master-1.wav");
    encode(request(&src, &out, PayloadSource::Text { text: "24-bit".into() }, "chacha20", 2, None), &quiet).unwrap();
    let after = AudioCarrier::load_wav(&out).unwrap();
    assert_eq!(after.bits, 24);
    assert!(original.samples.iter().zip(&after.samples).all(|(a, b)| (a - b).abs() <= 3));
    assert!(after.samples.iter().any(|s| s.abs() > 1 << 20));
    assert_eq!(reveal(&out, "correct horse", None).unwrap().1, b"24-bit");
}

#[test]
fn flac_in_wav_out_and_back_through_flac() {
    let d = dir("flac");
    let src = d.join("take.flac");
    write_flac(&tone(2, 16, 20_000), &src);
    let info = analyze(&src).unwrap();
    assert_eq!((info.kind.as_str(), info.format.as_str(), info.bits_per_sample), ("audio", "flac", Some(16)));
    let bad = d.join("take.flac.png");
    assert!(encode(request(&src, &bad, PayloadSource::Text { text: "x".into() }, "aes-gcm", 1, None), &quiet).is_err());
    let out = d.join("take.wav");
    encode(request(&src, &out, PayloadSource::Text { text: "flac carrier".into() }, "aes-gcm", 1, None), &quiet).unwrap();
    assert_eq!(reveal(&out, "correct horse", None).unwrap().1, b"flac carrier");
    let relossless = d.join("again.flac");
    write_flac(&AudioCarrier::load_wav(&out).unwrap(), &relossless);
    assert_eq!(reveal(&relossless, "correct horse", None).unwrap().1, b"flac carrier");
}

#[test]
fn refusals_are_clear() {
    let d = dir("refuse");
    let png = d.join("c.png");
    noise(40, 40).save(&png).unwrap();
    let wav = d.join("c.wav");
    tone(1, 16, 8000).save_wav(&wav).unwrap();
    let text = || PayloadSource::Text { text: "hi".into() };

    let err = encode(request(&wav, &d.join("o.png"), text(), "aes-gcm", 1, None), &quiet).unwrap_err().to_string();
    assert!(err.contains(".wav"), "{err}");
    let err = encode(request(&png, &d.join("o.wav"), text(), "aes-gcm", 1, None), &quiet).unwrap_err().to_string();
    assert!(err.contains(".png"), "{err}");
    let err = encode(request(&png, &png, text(), "aes-gcm", 1, None), &quiet).unwrap_err().to_string();
    assert!(err.contains("replace your original"), "{err}");

    let mut short = request(&png, &d.join("o.png"), text(), "aes-gcm", 1, None);
    short.password = "short".into();
    assert!(encode(short, &quiet).unwrap_err().to_string().contains("at least 8"));

    let mut dct = request(&png, &d.join("o.png"), text(), "aes-gcm", 1, None);
    dct.algorithm = Some("dct".into());
    assert!(encode(dct, &quiet).unwrap_err().to_string().contains("Only LSB"));

    let big_file = d.join("big.bin");
    let mut junk = vec![0u8; 50_000];
    let mut s = 1u32;
    for b in junk.iter_mut() {
        s = s.wrapping_mul(1_103_515_245).wrapping_add(12_345);
        *b = (s >> 16) as u8;
    }
    std::fs::write(&big_file, &junk).unwrap();
    let err = encode(
        request(&png, &d.join("o.png"), PayloadSource::File { path: big_file.to_string_lossy().into() }, "aes-gcm", 1, None),
        &quiet,
    )
    .unwrap_err()
    .to_string();
    assert!(err.contains("Raise the depth"), "{err}");

    let mp3 = d.join("song.mp3");
    std::fs::write(&mp3, b"ID3").unwrap();
    assert!(analyze(&mp3).unwrap_err().to_string().contains("lossy"));

    let float = d.join("float.wav");
    let spec = hound::WavSpec { channels: 1, sample_rate: 8000, bits_per_sample: 32, sample_format: hound::SampleFormat::Float };
    let mut w = hound::WavWriter::create(&float, spec).unwrap();
    for i in 0..4000 {
        w.write_sample((i as f32 * 0.01).sin()).unwrap();
    }
    w.finalize().unwrap();
    let err = encode(request(&float, &d.join("f.wav"), text(), "aes-gcm", 1, None), &quiet).unwrap_err().to_string();
    assert!(err.contains("float"), "{err}");
    assert!(!d.join("o.png").exists());
}

#[test]
fn version_1_files_still_open() {
    let d = dir("v1");
    let rgba = RgbaImage::from_fn(60, 60, |x, y| image::Rgba([(x * 4) as u8, (y * 4) as u8, 90, 255]));
    let mut c = Carrier::Image(ImageCarrier::from_dynamic(DynamicImage::ImageRgba8(rgba)));
    legacy::testing::encode_v1(&mut c, "old password", Some(1234), CipherId::AesGcm, 1, b"from 0.1.0");
    let path = d.join("old.png");
    c.save(&path).unwrap();
    let (r, data) = reveal(&path, "old password", Some("1234")).unwrap();
    assert_eq!(r.format_version, 1);
    assert_eq!(data, b"from 0.1.0");
    assert!(analyze(&path).unwrap().legacy.is_none());

    let mut plain = Carrier::Image(ImageCarrier::from_dynamic(DynamicImage::ImageRgba8(RgbaImage::new(60, 60))));
    legacy::testing::encode_v1(&mut plain, "old password", None, CipherId::ChaCha, 2, b"visible header");
    let path = d.join("plain.png");
    plain.save(&path).unwrap();
    let peek = analyze(&path).unwrap().legacy.expect("a 0.1.0 header without a seed is readable");
    assert_eq!((peek.cipher.as_str(), peek.bits), ("chacha20", 2));
}

#[test]
fn analysis_helpers() {
    let d = dir("analyze");
    let png = d.join("p.png");
    noise(30, 20).save(&png).unwrap();
    let info = analyze(&png).unwrap();
    assert_eq!((info.width, info.height, info.layout.as_deref()), (Some(30), Some(20), Some("rgb")));
    assert_eq!(info.capacity, [1u8, 2, 3, 4].map(|b| container::capacity(1800, b) as u64));
    assert!(info.capacity[2] > info.capacity[1] && info.capacity[2] < info.capacity[3]);
    let px = pixels(&png).unwrap();
    assert_eq!(px.len(), 8 + 30 * 20 * 4);
    assert_eq!(u32::from_le_bytes(px[..4].try_into().unwrap()), 30);

    let wav = d.join("w.wav");
    tone(1, 16, 10_000).save_wav(&wav).unwrap();
    let w = waveform(&wav, 100).unwrap();
    assert_eq!(w.peaks.len(), 100);
    assert!(w.peaks.iter().any(|p| p[1] > 0.5 && p[0] < -0.5));
    assert!(pixels(&wav).is_err());
}
