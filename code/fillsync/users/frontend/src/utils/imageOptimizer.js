/**
 * ============================================================================
 * FILE: frontend/src/utils/imageOptimizer.js
 * PURPOSE: Smart Document & Image Resizer Studio (Premium Feature).
 *          Automatically resizes and compresses photos/signatures/documents
 *          to exact government portal specifications (e.g. 20-50 KB for
 *          SSC/UPSC photos, 10-20 KB for signatures) WITHOUT blurring or
 *          cropping important edges!
 * ============================================================================
 */

export const OPTIMIZER_PRESETS = {
  passport_photo: {
    id: "passport_photo",
    label: "Govt Exam Passport Photo (SSC, UPSC, NTA, State)",
    width: 350,
    height: 450,
    minKB: 20,
    maxKB: 50,
    idealKB: 35,
    description: "350x450 px • 20 KB – 50 KB • Crisp Face Clarity • White Background",
    sharpen: true,
    enhanceContrast: false,
    fitMode: "cover"
  },
  signature: {
    id: "signature",
    label: "Scanned Signature (Banking, SSC, Railway)",
    width: 280,
    height: 120,
    minKB: 10,
    maxKB: 20,
    idealKB: 15,
    description: "280x120 px • 10 KB – 20 KB • Full Signature Fit • Dark Ink Boost",
    sharpen: true,
    enhanceContrast: true,
    fitMode: "contain"
  },
  postcard_photo: {
    id: "postcard_photo",
    label: "Postcard Size Photo (NEET / NTA Exams)",
    width: 480,
    height: 720,
    minKB: 50,
    maxKB: 100,
    idealKB: 75,
    description: "480x720 px • 50 KB – 100 KB • High Definition 4x6 Ratio",
    sharpen: true,
    enhanceContrast: false,
    fitMode: "cover"
  },
  document_scan: {
    id: "document_scan",
    label: "Marksheet / Certificate / ID Scan (A4 JPG)",
    width: 1000,
    height: 1400,
    minKB: 60,
    maxKB: 200,
    idealKB: 140,
    description: "Under 200 KB • Full Page Fit (No Cropping) • Sharp Text",
    sharpen: true,
    enhanceContrast: false,
    fitMode: "contain"
  },
  custom: {
    id: "custom",
    label: "Custom Portal Dimensions & KB Limit",
    width: 400,
    height: 400,
    minKB: 10,
    maxKB: 100,
    idealKB: 50,
    description: "Set your own Width, Height, Min KB & Max KB for any portal",
    sharpen: true,
    enhanceContrast: false,
    fitMode: "contain"
  }
};

/**
 * Estimates actual decoded byte size of a Base64 Data URL.
 */
export function getDataUrlBytes(dataUrl = "") {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1);
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/**
 * Optimizes an image File or Data URL to exact dimension & target KB specs
 * without blurring or chopping edges.
 *
 * @param {File|string} source - File object or Base64 data URL
 * @param {object} options - { preset, fileName, customMinKB, customMaxKB, customWidth, customHeight, fitMode }
 * @returns {Promise<{ dataUrl: string, sizeKB: string, width: number, height: number, fileName: string, format: string }>}
 */
export async function optimizeImage(source, options = {}) {
  const presetKey = options.preset || "passport_photo";
  const preset = OPTIMIZER_PRESETS[presetKey] || OPTIMIZER_PRESETS.passport_photo;

  let targetWidth = Math.max(50, Number(options.customWidth) || preset.width);
  let targetHeight = Math.max(50, Number(options.customHeight) || preset.height);
  const minKB = Math.max(1, Number(options.customMinKB) || preset.minKB);
  const maxKB = Math.max(minKB + 2, Number(options.customMaxKB) || preset.maxKB);
  const targetMinBytes = minKB * 1024;
  const targetMaxBytes = maxKB * 1024;
  const fitMode = options.fitMode || preset.fitMode || "contain";

  let imgDataUrl = "";
  let baseName = options.fileName ? String(options.fileName).replace(/\.[^/.]+$/, "") : "optimized_document";

  if (typeof source === "string") {
    if (source.startsWith("data:application/pdf")) {
      throw new Error("PDF files cannot be resized directly as an image. Please upload a JPG or PNG image to resize.");
    }
    imgDataUrl = source;
  } else if (source instanceof File) {
    if (source.type === "application/pdf" || source.name.toLowerCase().endsWith(".pdf")) {
      throw new Error("PDF files cannot be resized as an image. Please upload a JPG or PNG photo/scan.");
    }
    baseName = source.name.replace(/\.[^/.]+$/, "");
    imgDataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = () => reject(new Error("Could not read selected file."));
      reader.readAsDataURL(source);
    });
  } else {
    throw new Error("No valid image file provided.");
  }

  const originalFileName = `${baseName}_optimized.jpg`;

  // Load image into HTML Image object
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode image. Please upload a valid JPG, PNG, or WEBP file."));
    el.src = imgDataUrl;
  });

  const renderToCanvas = (w, h) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // Clean white background (removes transparent PNG black-box issues)
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);

    const srcRatio = img.width / img.height;
    const dstRatio = w / h;

    if (fitMode === "contain") {
      // Fit entire signature/document inside frame without cutting any edge
      let drawW = w;
      let drawH = h;
      let dx = 0;
      let dy = 0;

      if (srcRatio > dstRatio) {
        drawW = w;
        drawH = Math.round(w / srcRatio);
        dy = Math.round((h - drawH) / 2);
      } else {
        drawH = h;
        drawW = Math.round(h * srcRatio);
        dx = Math.round((w - drawW) / 2);
      }
      ctx.drawImage(img, 0, 0, img.width, img.height, dx, dy, drawW, drawH);
    } else {
      // Centered cover crop (ideal for passport/postcard photos)
      let sx = 0, sy = 0, sw = img.width, sh = img.height;
      if (srcRatio > dstRatio) {
        sw = img.height * dstRatio;
        sx = (img.width - sw) / 2;
      } else {
        sh = img.width / dstRatio;
        sy = (img.height - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    }

    // Optional: Enhance contrast for signatures so faint pen ink stays dark on pure white paper
    if (preset.enhanceContrast) {
      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const avg = (d[i] + d[i + 1] + d[i + 2]) / 3;
        if (avg > 195) {
          d[i] = 255;
          d[i + 1] = 255;
          d[i + 2] = 255;
        } else if (avg < 165) {
          d[i] = Math.max(0, Math.round(d[i] * 0.72));
          d[i + 1] = Math.max(0, Math.round(d[i + 1] * 0.72));
          d[i + 2] = Math.max(0, Math.round(d[i + 2] * 0.72));
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    return canvas;
  };

  const findBestJpegForCanvas = (canvas) => {
    let minQ = 0.08;
    let maxQ = 1.0;
    let chosenDataUrl = "";
    let chosenBytes = 0;

    for (let iter = 0; iter < 10; iter++) {
      const midQ = (minQ + maxQ) / 2;
      const testDataUrl = canvas.toDataURL("image/jpeg", midQ);
      const bytes = getDataUrlBytes(testDataUrl);

      // Prefer a result that is strictly <= targetMaxBytes when possible
      if (bytes <= targetMaxBytes || !chosenDataUrl || bytes < chosenBytes) {
        chosenDataUrl = testDataUrl;
        chosenBytes = bytes;
      }

      if (bytes > targetMaxBytes) {
        maxQ = midQ;
      } else if (bytes < targetMinBytes) {
        minQ = midQ;
      } else {
        chosenDataUrl = testDataUrl;
        chosenBytes = bytes;
        break;
      }
    }

    // Final guarantee check at lowest quality if still above maxBytes
    if (chosenBytes > targetMaxBytes) {
      const lowUrl = canvas.toDataURL("image/jpeg", 0.08);
      const lowBytes = getDataUrlBytes(lowUrl);
      if (lowBytes < chosenBytes) {
        chosenDataUrl = lowUrl;
        chosenBytes = lowBytes;
      }
    }

    return { dataUrl: chosenDataUrl, bytes: chosenBytes };
  };

  let canvas = renderToCanvas(targetWidth, targetHeight);
  let result = findBestJpegForCanvas(canvas);

  // If a large document scan is still above maxKB even at low JPEG quality, downscale dimensions smoothly
  let scaleAttempts = 0;
  while (result.bytes > targetMaxBytes && scaleAttempts < 4 && targetWidth > 200 && targetHeight > 200) {
    scaleAttempts++;
    const ratio = Math.sqrt(targetMaxBytes / result.bytes) * 0.92;
    targetWidth = Math.max(180, Math.round(targetWidth * ratio));
    targetHeight = Math.max(180, Math.round(targetHeight * ratio));
    canvas = renderToCanvas(targetWidth, targetHeight);
    result = findBestJpegForCanvas(canvas);
  }

  return {
    dataUrl: result.dataUrl,
    sizeKB: (result.bytes / 1024).toFixed(1),
    width: targetWidth,
    height: targetHeight,
    fileName: originalFileName,
    format: "image/jpeg"
  };
}
