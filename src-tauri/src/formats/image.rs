use anyhow::{Context, Result};
use image::{ColorType, DynamicImage, ExtendedColorType, ImageFormat};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Layout {
    Gray,
    GrayAlpha,
    Rgb,
    Rgba,
}

impl Layout {
    pub fn channels(self) -> usize {
        match self {
            Self::Gray => 1,
            Self::GrayAlpha => 2,
            Self::Rgb => 3,
            Self::Rgba => 4,
        }
    }

    pub fn color_channels(self) -> usize {
        match self {
            Self::Gray | Self::GrayAlpha => 1,
            Self::Rgb | Self::Rgba => 3,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Gray => "gray",
            Self::GrayAlpha => "gray-alpha",
            Self::Rgb => "rgb",
            Self::Rgba => "rgba",
        }
    }

    fn extended(self) -> ExtendedColorType {
        match self {
            Self::Gray => ExtendedColorType::L8,
            Self::GrayAlpha => ExtendedColorType::La8,
            Self::Rgb => ExtendedColorType::Rgb8,
            Self::Rgba => ExtendedColorType::Rgba8,
        }
    }
}

#[derive(Debug, Clone)]
pub struct ImageCarrier {
    pub width: u32,
    pub height: u32,
    pub layout: Layout,
    pub data: Vec<u8>,
}

impl ImageCarrier {
    pub fn load(path: &Path) -> Result<Self> {
        let img = image::open(path).with_context(|| format!("Could not read the image {}", display_name(path)))?;
        Ok(Self::from_dynamic(img))
    }

    pub fn from_dynamic(img: DynamicImage) -> Self {
        let (width, height) = (img.width(), img.height());
        let (layout, data) = match img.color() {
            ColorType::L8 | ColorType::L16 => (Layout::Gray, img.into_luma8().into_raw()),
            ColorType::La8 | ColorType::La16 => (Layout::GrayAlpha, img.into_luma_alpha8().into_raw()),
            c if c.has_alpha() => (Layout::Rgba, img.into_rgba8().into_raw()),
            _ => (Layout::Rgb, img.into_rgb8().into_raw()),
        };
        Self { width, height, layout, data }
    }

    pub fn slot_count(&self) -> usize {
        self.width as usize * self.height as usize * self.layout.color_channels()
    }

    #[inline]
    pub fn byte_index(&self, slot: usize) -> usize {
        let color = self.layout.color_channels();
        (slot / color) * self.layout.channels() + slot % color
    }

    pub fn save(&self, path: &Path, format: ImageFormat) -> Result<()> {
        image::save_buffer_with_format(path, &self.data, self.width, self.height, self.layout.extended(), format)
            .with_context(|| format!("Could not write {}", display_name(path)))
    }

    pub fn to_rgba(&self) -> Vec<u8> {
        let pixels = self.width as usize * self.height as usize;
        let mut out = Vec::with_capacity(pixels * 4);
        for px in self.data.chunks_exact(self.layout.channels()) {
            match self.layout {
                Layout::Gray => out.extend_from_slice(&[px[0], px[0], px[0], 255]),
                Layout::GrayAlpha => out.extend_from_slice(&[px[0], px[0], px[0], px[1]]),
                Layout::Rgb => out.extend_from_slice(&[px[0], px[1], px[2], 255]),
                Layout::Rgba => out.extend_from_slice(px),
            }
        }
        out
    }
}

pub fn display_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{GrayImage, RgbImage, RgbaImage};

    #[test]
    fn slots_skip_alpha() {
        let img = DynamicImage::ImageRgba8(RgbaImage::from_fn(3, 2, |x, y| image::Rgba([x as u8, y as u8, 9, 200])));
        let c = ImageCarrier::from_dynamic(img);
        assert_eq!(c.layout, Layout::Rgba);
        assert_eq!(c.slot_count(), 3 * 2 * 3);
        let touched: Vec<usize> = (0..c.slot_count()).map(|s| c.byte_index(s)).collect();
        assert!(touched.iter().all(|i| i % 4 != 3));
        assert_eq!(touched[..4], [0, 1, 2, 4]);
    }

    #[test]
    fn rgb_and_gray_keep_their_layout() {
        let rgb = ImageCarrier::from_dynamic(DynamicImage::ImageRgb8(RgbImage::new(4, 4)));
        assert_eq!((rgb.layout, rgb.slot_count()), (Layout::Rgb, 48));
        let gray = ImageCarrier::from_dynamic(DynamicImage::ImageLuma8(GrayImage::new(4, 4)));
        assert_eq!((gray.layout, gray.slot_count()), (Layout::Gray, 16));
        assert_eq!(gray.to_rgba().len(), 64);
    }
}
