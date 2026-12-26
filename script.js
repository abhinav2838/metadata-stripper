// 1. Grab references to HTML elements (similar to pointers in C++)
const dropZone = document.getElementById("drop-zone");
const fileInput = document.getElementById("file-input");
const resultsList = document.getElementById("results-list");
const formatSelect = document.getElementById("format-select");
const qualitySlider = document.getElementById("quality-slider");
const qualityVal = document.getElementById("quality-val");
const dimensionTypeSelect = document.getElementById("dimension-type");
const maxDimensionInput = document.getElementById("max-dimension");
const batchActions = document.getElementById("batch-actions");
const downloadZipBtn = document.getElementById("download-zip-btn");

const applySettingsBtn = document.getElementById("apply-settings-btn");

let originalFiles = []; // Stores the uploaded raw files so we can re-process them later

// Store processed files in an array for batch ZIP downloads
let cleanedFiles = [];

// Update quality percentage text when slider moves
qualitySlider.addEventListener("input", () => {
  qualityVal.textContent = qualitySlider.value;
});

// Re-process existing images when "Apply Settings" is clicked
applySettingsBtn.addEventListener("click", () => {
  if (originalFiles.length === 0) {
    return;
  }
  handleFiles(originalFiles);
});

// 2. Drag-and-Drop & File Picker Event Listeners
dropZone.addEventListener("click", () => fileInput.click());

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault(); // Stop browser from opening the image in a new tab
  dropZone.classList.add("dragover");
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("dragover");
});

dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("dragover");
  handleFiles(e.dataTransfer.files);
});

fileInput.addEventListener("change", (e) => {
  handleFiles(e.target.files);
});

// Helper: Format bytes into KB or MB
function formatBytes(bytes) {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}

// 3. Main Processing Loop
async function handleFiles(files) {
  // Free memory from any previous preview images
  resultsList.querySelectorAll("img").forEach((img) => {
    URL.revokeObjectURL(img.src);
  });

  resultsList.innerHTML = "";
  cleanedFiles = [];
  batchActions.classList.add("hidden");

  // Filter only JPEG and PNG files
  const validFiles = Array.from(files).filter(
    (f) => f.type === "image/jpeg" || f.type === "image/png"
  );

  if (validFiles.length === 0) {
    alert("Please drop valid JPEG or PNG images.");
    return;
  }

  // Save these valid files globally so "Apply Settings" can reuse them
  originalFiles = validFiles;
  applySettingsBtn.disabled=false;

  for (const file of validFiles) {
    await processSingleImage(file);
  }

  if (cleanedFiles.length > 1) {
    batchActions.classList.remove("hidden");
  }
}

// 4. Extract EXIF + Scrub via Canvas
async function processSingleImage(file) {
  // Step 4a: Read EXIF metadata using exifr library
  let exifData = null;
  try {
    exifData = await exifr.parse(file, { gps: true });
  } catch (err) {
    console.warn("Could not parse EXIF:", err);
  }

  // Step 4b: Load file into an Image object to read dimensions and draw to canvas
  const img = new Image();
  const objectUrl = URL.createObjectURL(file);
  img.src = objectUrl;

  await new Promise((resolve) => (img.onload = resolve));

  // Calculate target dimensions (Brownie Point: Max Width resizing)
  // Calculate target dimensions preserving aspect ratio
  let targetWidth = img.width;
  let targetHeight = img.height;
  const maxLimit = parseInt(maxDimensionInput.value);
  const resizeBy = dimensionTypeSelect.value; // "width" or "height"

  if (maxLimit && maxLimit > 0) {
    if (resizeBy === "width" && targetWidth > maxLimit) {
      const ratio = maxLimit / targetWidth;
      targetWidth = maxLimit;
      targetHeight = Math.round(img.height * ratio);
    } else if (resizeBy === "height" && targetHeight > maxLimit) {
      const ratio = maxLimit / targetHeight;
      targetHeight = maxLimit;
      targetWidth = Math.round(img.width * ratio);
    }
  }

  // Step 4c: Draw image onto off-screen HTML5 <canvas>
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  // Release original image memory
  URL.revokeObjectURL(objectUrl);

  // Determine output MIME type (Brownie Point: Format Conversion)
  const outputMime =
    formatSelect.value === "original" ? file.type : formatSelect.value;
  const quality = parseInt(qualitySlider.value) / 100;

  // Step 4d: Export clean pixel buffer as a new Blob (Metadata is stripped here!)
  const cleanBlob = await new Promise((resolve) =>
    canvas.toBlob(resolve, outputMime, quality)
  );

  // Build new filename
  const extMap = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const baseName = file.name.substring(0, file.name.lastIndexOf("."));
  const cleanFileName = `${baseName}_clean.${extMap[outputMime]}`;

  cleanedFiles.push({ name: cleanFileName, blob: cleanBlob });

  // Step 4e: Render UI Card
  renderCard({
    originalName: file.name,
    cleanName: cleanFileName,
    origWidth: img.width,
    origHeight: img.height,
    newWidth: targetWidth,
    newHeight: targetHeight,
    origSize: file.size,
    newSize: cleanBlob.size,
    exifData,
    cleanBlob,
  });
}

// 5. Build HTML Card for Each Processed Image

function renderCard(data) {
  const card = document.createElement("div");
  card.className = "card";

  // Format EXIF dictionary into readable lines
  let exifHtml = "<em>No EXIF metadata found in this image.</em>";
  if (data.exifData && Object.keys(data.exifData).length > 0) {
    exifHtml = Object.entries(data.exifData)
      .map(([key, val]) => `<div><strong>${key}:</strong> ${val}</div>`)
      .join("");
  }

  const downloadUrl = URL.createObjectURL(data.cleanBlob);

  card.innerHTML = `
    

    <div class="card-details">
      <div class="card-header">
        <div>
          <strong>${data.originalName}</strong><br/>
          <small>Dimensions: ${data.origWidth}×${data.origHeight} → ${data.newWidth}×${data.newHeight}</small>
        </div>
        <div class="size-badge">
          ${formatBytes(data.origSize)} → ${formatBytes(data.newSize)}
        </div>
      </div>
      <div class="exif-box">${exifHtml}</div>
      <a href="${downloadUrl}" download="${data.cleanName}" class="btn primary">
        Download Clean Image
      </a>
    </div>

    <div class="card-preview">
      <img src="${downloadUrl}" alt="Converted preview of ${data.cleanName}" />
    </div>
  `;

  resultsList.appendChild(card);
}

// 6. Batch ZIP Download (Brownie Point)
downloadZipBtn.addEventListener("click", async () => {
  const zip = new JSZip();
  cleanedFiles.forEach((file) => {
    zip.file(file.name, file.blob);
  });

  const zipBlob = await zip.generateAsync({ type: "blob" });
  const zipUrl = URL.createObjectURL(zipBlob);

  const a = document.createElement("a");
  a.href = zipUrl;
  a.download = "scrubbed_images.zip";
  a.click();
  URL.revokeObjectURL(zipUrl);
});