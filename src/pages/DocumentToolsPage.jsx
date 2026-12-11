import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import AppFooter from "@/components/AppFooter";
import AppHeader from "@/components/AppHeader";
import Icon from "@/components/Icon";

const IMAGE_LIMIT = 20;
const FILE_SIZE_LIMIT = 40 * 1024 * 1024;
const TOTAL_IMAGE_SIZE_LIMIT = 100 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"]);

const TOOLS = [
  { id: "merge", title: "Merge PDF", description: "Gabungkan beberapa PDF menjadi satu file.", icon: "mergePdf", accept: ".pdf,application/pdf", multiple: true },
  { id: "split", title: "Split PDF", description: "Pilih, urutkan, dan putar halaman sebelum mengunduh PDF.", icon: "splitPdf", accept: ".pdf,application/pdf" },
  { id: "compress", title: "Compress PDF", description: "Perkecil ukuran dengan meraster halaman.", icon: "compressPdf", accept: ".pdf,application/pdf" },
  { id: "image", title: "Image to PDF", description: "Satukan gambar menjadi satu PDF.", icon: "imageFile", accept: "image/jpeg,image/png,image/webp,image/gif,image/bmp", multiple: true },
  { id: "pdf-to-word", title: "PDF to Word", description: "Ekstrak teks PDF ke dokumen Word.", icon: "pdfToWord", accept: ".pdf,application/pdf" },
  { id: "word-to-pdf", title: "Word to PDF", description: "Ubah teks dokumen Word menjadi PDF.", icon: "wordToPdf", accept: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
];
const COMPRESSION_PRESETS = [
  { id: "maximum", title: "Kompresi maksimal", description: "File lebih kecil, kualitas gambar lebih rendah.", quality: 35 },
  { id: "recommended", title: "Direkomendasikan", description: "Seimbang antara ukuran file dan kualitas.", quality: 65 },
  { id: "high-quality", title: "Kualitas tinggi", description: "Gambar lebih tajam, ukuran file cenderung lebih besar.", quality: 85 },
];

function getBaseName(name) {
  return name.replace(/\.[^.]+$/, "") || "dokumen";
}

function isPdf(file) {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

function isWordDocument(file) {
  return file.name.toLowerCase().endsWith(".docx") ||
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
}

function isImage(file) {
  return file.type.startsWith("image/");
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  return { blob, name, url };
}

function getOutputNameParts(name) {
  const extensionIndex = name.lastIndexOf(".");
  return extensionIndex > 0
    ? { baseName: name.slice(0, extensionIndex), extension: name.slice(extensionIndex) }
    : { baseName: name, extension: "" };
}

function sanitizeOutputName(value) {
  return value.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/[. ]+$/g, "");
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let size = bytes / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(size)} ${units[unitIndex]}`;
}

async function createCompressionPreview(file, rotation, quality, shouldCancel = () => false) {
  const originalBytes = new Uint8Array(await file.arrayBuffer());
  const [{ jsPDF }, pdfjs] = await Promise.all([
    import("jspdf"),
    import("pdfjs-dist/legacy/build/pdf.mjs"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const pdfDocument = await pdfjs.getDocument({ data: new Uint8Array(originalBytes) }).promise;
  let pdf;
  let firstPagePreview = "";

  try {
    for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
      if (shouldCancel()) return null;
      const page = await pdfDocument.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1.5, rotation: page.rotate + rotation });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("Browser tidak dapat memproses halaman PDF.");
      await page.render({ canvasContext: context, viewport, background: "#fff" }).promise;
      const pageWidth = viewport.width / 1.5;
      const pageHeight = viewport.height / 1.5;
      const image = canvas.toDataURL("image/jpeg", quality / 100);
      if (pageNumber === 1) firstPagePreview = image;
      if (pageNumber === 1) pdf = new jsPDF({ unit: "pt", format: [pageWidth, pageHeight], compress: true });
      else pdf.addPage([pageWidth, pageHeight]);
      pdf.addImage(image, "JPEG", 0, 0, pageWidth, pageHeight, undefined, "FAST");
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    await pdfDocument.destroy();
  }

  if (!pdf) throw new Error("Tidak ada halaman yang dapat dikompresi.");
  const compressedBlob = pdf.output("blob");
  const reduced = compressedBlob.size < originalBytes.byteLength;
  const preserveOriginal = !reduced && rotation === 0;
  const blob = preserveOriginal
    ? new Blob([originalBytes], { type: "application/pdf" })
    : compressedBlob;

  return {
    blob,
    firstPagePreview,
    preserveOriginal,
    reduced,
    percent: Math.max(1, Math.round((1 - blob.size / originalBytes.byteLength) * 100)),
  };
}

async function createFileThumbnail(file) {
  if (isWordDocument(file)) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { type: "word", text: value.trim().slice(0, 900) };
  }

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let pdfDocument;
  try {
    pdfDocument = await loadingTask.promise;
    const page = await pdfDocument.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(1, 260 / baseViewport.width) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Browser tidak dapat membuat pratinjau PDF.");
    await page.render({ canvasContext: context, viewport, background: "#fff" }).promise;
    const thumbnail = {
      type: "pdf",
      src: canvas.toDataURL("image/jpeg", 0.8),
      pageCount: pdfDocument.numPages,
    };
    canvas.width = 0;
    canvas.height = 0;
    return thumbnail;
  } finally {
    await (pdfDocument?.destroy() || loadingTask.destroy());
  }
}

function FilePagePreview({ item, thumbnail, rotation, onPreview, actions, disabled }) {
  return (
    <div className="document-file-page-preview">
      <button
        className="document-file-page-open"
        type="button"
        onClick={onPreview}
        disabled={disabled}
        aria-label={`Pratinjau ${item.file.name}`}
        title="Lihat pratinjau"
      >
        {thumbnail?.type === "pdf" ? (
          <img
            src={thumbnail.src}
            alt={`Halaman pertama dari ${item.file.name}`}
            style={{ transform: `rotate(${rotation}deg)` }}
          />
        ) : thumbnail?.type === "word" ? (
          <div className="document-word-page-preview" style={{ transform: `rotate(${rotation}deg)` }}>
            <span className="document-word-page-lines" aria-hidden="true" />
            <span>{thumbnail.text || "Dokumen ini tidak memiliki teks yang dapat ditampilkan."}</span>
          </div>
        ) : thumbnail?.error ? (
          <span className="document-file-preview-error">Pratinjau tidak tersedia</span>
        ) : (
          <span className="document-file-preview-loading">
            <span className="document-split-loading-spinner" />
            Memuat pratinjau...
          </span>
        )}
      </button>
      <div className="document-image-actions">
        {actions}
      </div>
    </div>
  );
}

function ReorderableList({
  items,
  onReorder,
  renderItem,
  className = "",
  disabled = false,
  showOrderControls = true,
}) {
  function moveItem(fromIndex, toIndex) {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || toIndex >= items.length) return;
    const reordered = [...items];
    const [item] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, item);
    onReorder(reordered);
  }

  return (
    <div className={`document-sortable-list ${className}`}>
      {items.map((item, index) => (
        <div
          className="document-sortable-item"
          key={item.id || `${item.name}-${index}`}
          draggable={!disabled}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/x-document-file-index", String(index));
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            const draggedIndex = event.dataTransfer.getData("application/x-document-file-index");
            if (!draggedIndex) return;
            const fromIndex = Number(draggedIndex);
            moveItem(fromIndex, index);
          }}
        >
          {renderItem(item, index, { moveItem })}
          {showOrderControls && (
            <div className="document-order-controls" aria-label={`Ubah urutan item ${index + 1}`}>
              <button
                type="button"
                onClick={() => moveItem(index, index - 1)}
                disabled={disabled || index === 0}
                aria-label={`Pindahkan item ${index + 1} ke atas`}
                title="Pindahkan ke atas"
                data-tooltip="Pindahkan ke atas"
              >
                <Icon name="sortUp" size={16} />
              </button>
              <button
                type="button"
                onClick={() => moveItem(index, index + 1)}
                disabled={disabled || index === items.length - 1}
                aria-label={`Pindahkan item ${index + 1} ke bawah`}
                title="Pindahkan ke bawah"
                data-tooltip="Pindahkan ke bawah"
              >
                <Icon name="sortDown" size={16} />
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function FileDropZone({
  inputRef,
  accept,
  multiple = false,
  title,
  formats,
  compact = false,
  dragging = false,
  disabled = false,
  onFiles,
  onDragStateChange,
}) {
  function handleDrop(event) {
    event.preventDefault();
    event.stopPropagation();
    onDragStateChange(false);
    if (!disabled) onFiles(Array.from(event.dataTransfer.files || []));
  }

  function handleDragOver(event) {
    event.preventDefault();
    if (!disabled && Array.from(event.dataTransfer.types || []).includes("Files")) {
      onDragStateChange(true);
    }
  }

  return (
    <div
      className={`document-dropzone${compact ? " is-compact" : ""}${dragging ? " is-dragging" : ""}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(event) => {
        if (!disabled && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onDragStateChange(false);
      }}
      onDrop={handleDrop}
    >
      <span className="document-dropzone-icon"><Icon name="plus" size={compact ? 21 : 24} /></span>
      <strong>{dragging ? "Lepaskan file di sini" : title}</strong>
      {!compact && <span>Seret file ke sini atau klik untuk memilih dari perangkat</span>}
      <span className="document-dropzone-formats">{formats}</span>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = "";
          onFiles(files);
        }}
        aria-label={title}
      />
    </div>
  );
}

function DocumentToolsPage() {
  const { toolId } = useParams();
  const navigate = useNavigate();
  const activeTool = TOOLS.some((tool) => tool.id === toolId) ? toolId : "image";
  const [images, setImages] = useState([]);
  const [pdfFiles, setPdfFiles] = useState([]);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [activeFileId, setActiveFileId] = useState("");
  const [splitPages, setSplitPages] = useState([]);
  const [splitSourcePages, setSplitSourcePages] = useState([]);
  const [splitLoading, setSplitLoading] = useState(false);
  const [splitProgress, setSplitProgress] = useState({ current: 0, total: 0 });
  const [fileThumbnails, setFileThumbnails] = useState({});
  const [quality, setQuality] = useState(65);
  const [compressionMode, setCompressionMode] = useState("recommended");
  const [compressionPreview, setCompressionPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [savingOutput, setSavingOutput] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [output, setOutput] = useState(null);
  const [operationPreview, setOperationPreview] = useState(null);
  const [outputBaseName, setOutputBaseName] = useState("");
  const [preview, setPreview] = useState(null);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const imageInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const dragEnterCountRef = useRef(0);
  const handleSelectedFilesRef = useRef(null);
  const imageListRef = useRef(images);
  const previewRequestRef = useRef(0);
  const previousToolRef = useRef(activeTool);
  imageListRef.current = images;

  const currentTool = TOOLS.find((tool) => tool.id === activeTool);
  const activeFile = selectedFiles.find((item) => item.id === activeFileId) || selectedFiles[0] || null;
  const selectedFile = activeFile?.file || null;
  const compressionPreviewKey = activeFile
    ? `${activeFile.id}:${activeFile.rotation}:${quality}`
    : "";
  const currentCompressionPreview = compressionPreview?.key === compressionPreviewKey
    ? compressionPreview
    : null;
  const operationPreviewKey = JSON.stringify({
    tool: activeTool,
    images: activeTool === "image" ? images.map(({ id, rotation }) => [id, rotation]) : null,
    pdfFiles: activeTool === "merge" ? pdfFiles.map(({ id, rotation }) => [id, rotation]) : null,
    file: activeTool !== "image" && activeTool !== "merge" && activeFile
      ? [activeFile.id, activeFile.rotation]
      : null,
    splitPages: activeTool === "split"
      ? splitPages.map(({ id, sourcePageIndex, rotation, selected }) => [id, sourcePageIndex, rotation, selected])
      : null,
  });
  const currentOperationPreview = operationPreview?.key === operationPreviewKey
    ? operationPreview
    : null;
  const canPreviewOperation = activeTool === "image"
    ? images.length > 0
    : activeTool === "merge"
      ? pdfFiles.length >= 2
      : activeTool === "split"
        ? Boolean(selectedFile && !splitLoading && splitPages.some((page) => page.selected))
        : Boolean(selectedFile);
  const fileThumbnailItems = activeTool === "merge"
    ? pdfFiles
    : activeTool === "split"
      ? []
      : selectedFiles;
  const fileThumbnailKey = fileThumbnailItems.map((item) => item.id).join("|");

  useEffect(() => () => {
    imageListRef.current.forEach((image) => URL.revokeObjectURL(image.previewUrl));
  }, []);

  useEffect(() => {
    if (!output) return undefined;
    return () => URL.revokeObjectURL(output.url);
  }, [output]);

  useEffect(() => {
    if (!operationPreview?.result?.url) return undefined;
    return () => URL.revokeObjectURL(operationPreview.result.url);
  }, [operationPreview?.result?.url]);

  useEffect(() => {
    if (operationPreview && operationPreview.key !== operationPreviewKey) {
      setOperationPreview(null);
    }
  }, [operationPreview?.key, operationPreviewKey]);

  useEffect(() => {
    let cancelled = false;
    setFileThumbnails({});
    if (!fileThumbnailItems.length) return undefined;

    async function renderFileThumbnails() {
      for (const item of fileThumbnailItems) {
        if (cancelled) return;
        try {
          const thumbnail = await createFileThumbnail(item.file);
          if (cancelled) return;
          setFileThumbnails((current) => ({ ...current, [item.id]: thumbnail }));
        } catch (thumbnailError) {
          console.error(`Pratinjau ${item.file.name} gagal dibuat.`, thumbnailError);
          if (cancelled) return;
          setFileThumbnails((current) => ({
            ...current,
            [item.id]: { error: "Pratinjau file tidak dapat dibuat." },
          }));
        }
      }
    }

    void renderFileThumbnails();
    return () => {
      cancelled = true;
    };
  }, [activeTool, fileThumbnailKey]);

  useEffect(() => {
    if (activeTool !== "compress" || !selectedFile || !activeFile) {
      setCompressionPreview(null);
      return undefined;
    }

    let cancelled = false;
    const key = compressionPreviewKey;
    setCompressionPreview({ key, status: "loading" });
    const timeoutId = window.setTimeout(async () => {
      try {
        const result = await createCompressionPreview(
          selectedFile,
          activeFile.rotation,
          quality,
          () => cancelled
        );
        if (!cancelled && result) setCompressionPreview({ key, status: "ready", result });
      } catch (previewError) {
        if (!cancelled) {
          console.error("Pratinjau kompresi gagal dihitung.", previewError);
          setCompressionPreview({
            key,
            status: "error",
            error: previewError.message || "Pratinjau kompresi tidak dapat dibuat.",
          });
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [activeTool, selectedFile, activeFile?.id, activeFile?.rotation, quality, compressionPreviewKey]);

  useEffect(() => {
    if (!preview) return undefined;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview?.url]);

  useEffect(() => {
    if (activeTool !== "split" || !selectedFile) {
      setSplitPages([]);
      setSplitSourcePages([]);
      setSplitLoading(false);
      setSplitProgress({ current: 0, total: 0 });
      return undefined;
    }

    let cancelled = false;
    let loadingTask;
    let pdfDocument;
    const renderTasks = [];
    setSplitPages([]);
    setSplitSourcePages([]);
    setSplitLoading(true);
    setSplitProgress({ current: 0, total: 0 });

    async function renderPageThumbnails() {
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        loadingTask = pdfjs.getDocument({ data: new Uint8Array(await selectedFile.arrayBuffer()) });
        pdfDocument = await loadingTask.promise;
        if (cancelled) return;
        setSplitProgress({ current: 0, total: pdfDocument.numPages });

        const renderedPages = [];
        for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
          if (cancelled) return;
          const page = await pdfDocument.getPage(pageNumber);
          const baseViewport = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(1, 220 / baseViewport.width) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d", { alpha: false });
          if (!context) throw new Error("Browser tidak dapat membuat pratinjau halaman PDF.");
          const renderTask = page.render({ canvasContext: context, viewport, background: "#fff" });
          renderTasks.push(renderTask);
          await renderTask.promise;
          if (cancelled) return;
          const splitPage = {
            id: `${Date.now()}-${Math.random()}-${pageNumber}`,
            sourcePageIndex: pageNumber - 1,
            pageNumber,
            previewUrl: canvas.toDataURL("image/jpeg", 0.78),
            rotation: 0,
            selected: true,
          };
          renderedPages.push(splitPage);
          setSplitPages((current) => [...current, splitPage]);
          setSplitProgress({ current: pageNumber, total: pdfDocument.numPages });
          canvas.width = 0;
          canvas.height = 0;
        }
        if (!cancelled) setSplitSourcePages(renderedPages);
      } catch (renderError) {
        if (!cancelled) {
          console.error("Pratinjau halaman PDF gagal dibuat.", renderError);
          setError("Halaman PDF tidak dapat ditampilkan. Pastikan file PDF valid dan coba lagi.");
        }
      } finally {
        if (!cancelled) setSplitLoading(false);
      }
    }

    void renderPageThumbnails();
    return () => {
      cancelled = true;
      renderTasks.forEach((task) => task.cancel());
      const destroyTask = pdfDocument?.destroy() || loadingTask?.destroy();
      if (destroyTask) {
        void destroyTask.catch((destroyError) => {
          console.error("Dokumen PDF pratinjau gagal ditutup.", destroyError);
        });
      }
    };
  }, [activeTool, selectedFile]);

  useEffect(() => {
    if (!TOOLS.some((tool) => tool.id === toolId)) {
      navigate("/document-tools/image", { replace: true });
      return;
    }
    if (previousToolRef.current === activeTool) return;
    previousToolRef.current = activeTool;
    closePreview();
    setSelectedFiles([]);
    setActiveFileId("");
    setPdfFiles([]);
    setSplitPages([]);
    setSplitSourcePages([]);
    setError("");
    setNotice("");
    setOutput(null);
    setOutputBaseName("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [activeTool, navigate, toolId]);

  useEffect(() => {
    if (!preview && !operationPreview) return undefined;
    function handlePreviewKeyDown(event) {
      if (event.key === "Escape") {
        closePreview();
        setOperationPreview((current) => current ? { ...current, isOpen: false } : current);
      }
    }
    window.addEventListener("keydown", handlePreviewKeyDown);
    return () => window.removeEventListener("keydown", handlePreviewKeyDown);
  }, [preview, operationPreview]);

  useEffect(() => {
    if (activeTool !== "image" || busy) return undefined;
    function handlePaste(event) {
      const clipboardItems = Array.from(event.clipboardData?.items || []);
      const pastedImages = clipboardItems
        .filter((item) => item.type.startsWith("image/"))
        .map((item) => item.getAsFile())
        .filter(Boolean);
      if (!pastedImages.length) return;
      event.preventDefault();
      addImages(pastedImages);
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [activeTool, busy, images.length]);

  function addImages(files) {
    const accepted = [];
    const rejected = [];
    let remaining = IMAGE_LIMIT - images.length;
    let remainingBytes = TOTAL_IMAGE_SIZE_LIMIT - images.reduce((total, image) => total + image.file.size, 0);
    for (const file of files) {
      if (!IMAGE_TYPES.has(file.type)) {
        rejected.push(`${file.name}: format gambar tidak didukung`);
      } else if (file.size > FILE_SIZE_LIMIT) {
        rejected.push(`${file.name}: ukuran melebihi 40 MB`);
      } else if (file.size > remainingBytes) {
        rejected.push(`${file.name}: total ukuran gambar maksimal 100 MB`);
      } else if (remaining <= 0) {
        rejected.push(`Maksimal ${IMAGE_LIMIT} gambar per PDF`);
      } else {
        accepted.push({
          id: `${Date.now()}-${Math.random()}`,
          file,
          previewUrl: URL.createObjectURL(file),
          rotation: 0,
        });
        remaining -= 1;
        remainingBytes -= file.size;
      }
    }
    if (accepted.length) {
      setImages((current) => [...current, ...accepted]);
      setError("");
      setNotice(`${accepted.length} gambar ditambahkan. Anda juga dapat menekan Ctrl+V untuk paste gambar.`);
      setOutput(null);
    }
    if (rejected.length) setError(rejected.join(". "));
  }

  function closePreview() {
    previewRequestRef.current += 1;
    setPreview(null);
  }

  async function openFilePreview(file, rotation = 0, rotateTarget = null) {
    closePreview();
    const requestId = previewRequestRef.current;
    const nextPreview = {
      file,
      url: URL.createObjectURL(file),
      rotation,
      rotateTarget,
      loading: isWordDocument(file),
      text: "",
      error: "",
    };
    setPreview(nextPreview);

    if (!isWordDocument(file)) return;
    try {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      if (previewRequestRef.current !== requestId) return;
      setPreview((current) => current?.url === nextPreview.url
        ? { ...current, loading: false, text: value }
        : current);
    } catch (previewError) {
      console.error("Pratinjau dokumen Word gagal dimuat.", previewError);
      if (previewRequestRef.current !== requestId) return;
      setPreview((current) => current?.url === nextPreview.url
        ? { ...current, loading: false, error: "Teks dokumen tidak dapat dibaca untuk pratinjau." }
        : current);
    }
  }

  function removePdfFileById(id) {
    const removed = pdfFiles.find((item) => item.id === id);
    if (preview?.file === removed?.file) closePreview();
    setPdfFiles((current) => current.filter((item) => item.id !== id));
    setOutput(null);
    setNotice("");
  }

  function rotateImage(id) {
    setImages((current) => current.map((image) =>
      image.id === id ? { ...image, rotation: (image.rotation + 90) % 360 } : image
    ));
    setOutput(null);
  }

  function duplicateImage(image) {
    if (images.length >= IMAGE_LIMIT) {
      setError(`Maksimal ${IMAGE_LIMIT} gambar per PDF.`);
      return;
    }
    if (images.reduce((total, item) => total + item.file.size, 0) + image.file.size > TOTAL_IMAGE_SIZE_LIMIT) {
      setError("Total ukuran gambar maksimal 100 MB.");
      return;
    }
    setImages((current) => [...current, {
      ...image,
      id: `${Date.now()}-${Math.random()}`,
      previewUrl: URL.createObjectURL(image.file),
    }]);
    setError("");
    setNotice(`${image.file.name} berhasil diduplikasi.`);
    setOutput(null);
  }

  function rotatePdfFile(id) {
    setPdfFiles((current) => current.map((item) =>
      item.id === id ? { ...item, rotation: (item.rotation + 90) % 360 } : item
    ));
    setOutput(null);
  }

  function clearPdfFiles() {
    if (pdfFiles.some((item) => item.file === preview?.file)) closePreview();
    setPdfFiles([]);
    setOutput(null);
    setError("");
    setNotice("");
  }

  function duplicatePdfFile(item) {
    if (pdfFiles.length >= 20) {
      setError("Maksimal 20 file PDF untuk digabung.");
      return;
    }
    setPdfFiles((current) => [...current, { ...item, id: `${Date.now()}-${Math.random()}` }]);
    setError("");
    setNotice(`${item.file.name} berhasil diduplikasi.`);
    setOutput(null);
  }

  function removeSelectedFileById(id) {
    const removed = selectedFiles.find((item) => item.id === id);
    if (preview?.file === removed?.file) closePreview();
    const remaining = selectedFiles.filter((item) => item.id !== id);
    setSelectedFiles(remaining);
    if (activeFileId === id) setActiveFileId(remaining[0]?.id || "");
    setOutput(null);
    setError("");
    setNotice("");
  }

  function duplicateSelectedFile(item) {
    if (selectedFiles.length >= 20) {
      setError("Maksimal 20 file untuk diproses.");
      return;
    }
    const duplicate = { ...item, id: `${Date.now()}-${Math.random()}` };
    setSelectedFiles((current) => [...current, duplicate]);
    setActiveFileId(duplicate.id);
    setError("");
    setNotice(`${item.file.name} berhasil diduplikasi.`);
    setOutput(null);
  }

  function rotateSelectedFile(id) {
    setSelectedFiles((current) => current.map((item) =>
      item.id === id ? { ...item, rotation: (item.rotation + 90) % 360 } : item
    ));
    setOutput(null);
  }

  function rotateSplitPage(id) {
    setSplitPages((current) => current.map((page) =>
      page.id === id ? { ...page, rotation: (page.rotation + 90) % 360 } : page
    ));
    setPreview((current) => current?.rotateTarget?.type === "split" && current.rotateTarget.id === id
      ? { ...current, rotation: (current.rotation + 90) % 360 }
      : current);
    setOutput(null);
  }

  function duplicateSplitPage(page) {
    setSplitPages((current) => {
      const pagePosition = current.findIndex((item) => item.id === page.id);
      if (pagePosition < 0) return current;
      const duplicate = { ...page, id: `${Date.now()}-${Math.random()}` };
      return [...current.slice(0, pagePosition + 1), duplicate, ...current.slice(pagePosition + 1)];
    });
    setOutput(null);
  }

  function removeSplitPage(id) {
    if (preview?.rotateTarget?.type === "split" && preview.rotateTarget.id === id) closePreview();
    setSplitPages((current) => current.filter((page) => page.id !== id));
    setOutput(null);
  }

  function toggleSplitPage(id) {
    setSplitPages((current) => current.map((page) =>
      page.id === id ? { ...page, selected: !page.selected } : page
    ));
    setOutput(null);
  }

  function reorderSplitPages(reorderedPages) {
    setSplitPages(reorderedPages);
    setOutput(null);
  }

  function restoreSplitPages() {
    setSplitPages(splitSourcePages.map((page) => ({
      ...page,
      id: `${Date.now()}-${Math.random()}-${page.pageNumber}`,
      rotation: 0,
      selected: true,
    })));
    setOutput(null);
  }

  function previewSplitPage(page) {
    closePreview();
    setPreview({
      file: selectedFile,
      url: page.previewUrl,
      rotation: page.rotation,
      rotateTarget: { type: "split", id: page.id, pageNumber: page.pageNumber },
      pageImage: true,
    });
  }

  function rotatePreview() {
    if (!preview) return;
    const rotation = (preview.rotation + 90) % 360;
    if (preview.rotateTarget?.type === "split") {
      rotateSplitPage(preview.rotateTarget.id);
      return;
    }
    setPreview((current) => current ? { ...current, rotation } : current);
    if (preview.rotateTarget?.type === "image") rotateImage(preview.rotateTarget.id);
    if (preview.rotateTarget?.type === "pdf") rotatePdfFile(preview.rotateTarget.id);
    if (preview.rotateTarget?.type === "single") rotateSelectedFile(preview.rotateTarget.id);
  }

  function selectAllSplitPages(selected) {
    setSplitPages((current) => current.map((page) => ({ ...page, selected })));
    setOutput(null);
  }

  function handleSelectedFiles(selected) {
    if (busy || !selected.length) return;
    setError("");
    setNotice("");
    setOutput(null);

    if (activeTool === "image") {
      addImages(selected);
      return;
    }

    if (activeTool === "merge") {
      const invalid = selected.find((file) => !isPdf(file) || file.size > FILE_SIZE_LIMIT);
      if (invalid) {
        setError(`${invalid.name}: pilih PDF berukuran maksimal 40 MB.`);
        return;
      }
      if (pdfFiles.length + selected.length > 20) {
        setError("Maksimal 20 file PDF untuk digabung.");
        return;
      }
      setPdfFiles((current) => [...current, ...selected.map((file) => ({
        id: `${Date.now()}-${Math.random()}-${file.name}`,
        file,
        rotation: 0,
      }))]);
      return;
    }

    const isPdfTool = ["split", "compress", "pdf-to-word"].includes(activeTool);
    const invalid = selected.find((file) =>
      file.size > FILE_SIZE_LIMIT ||
      (isPdfTool ? !isPdf(file) : !isWordDocument(file))
    );
    if (invalid) {
      setError(isPdfTool
        ? `${invalid.name}: pilih PDF valid berukuran maksimal 40 MB.`
        : `${invalid.name}: pilih dokumen Word .docx berukuran maksimal 40 MB.`);
      return;
    }
    const newFiles = selected.map((item) => ({ id: `${Date.now()}-${Math.random()}-${item.name}`, file: item, rotation: 0 }));
    if (selectedFiles.length + newFiles.length > 20) {
      setError("Maksimal 20 file untuk diproses.");
      return;
    }
    if (newFiles.length) {
      setSelectedFiles((current) => [...current, ...newFiles]);
      setActiveFileId((current) => current || newFiles[0].id);
    }
  }

  handleSelectedFilesRef.current = handleSelectedFiles;

  function updateDraggingFiles(isDragging) {
    if (!isDragging) dragEnterCountRef.current = 0;
    setDraggingFiles(isDragging);
  }

  useEffect(() => {
    function isFileDrag(event) {
      return Array.from(event.dataTransfer?.types || []).includes("Files");
    }

    function handleDragEnter(event) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      dragEnterCountRef.current += 1;
      setDraggingFiles(true);
    }

    function handleDragOver(event) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (!busy) event.dataTransfer.dropEffect = "copy";
      setDraggingFiles(true);
    }

    function handleDragLeave(event) {
      if (!isFileDrag(event)) return;
      dragEnterCountRef.current = Math.max(0, dragEnterCountRef.current - 1);
      if (dragEnterCountRef.current === 0) setDraggingFiles(false);
    }

    function handleDrop(event) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      dragEnterCountRef.current = 0;
      setDraggingFiles(false);
      if (event.target instanceof Element && event.target.closest(".document-dropzone")) return;
      handleSelectedFilesRef.current?.(Array.from(event.dataTransfer.files || []));
    }

    window.addEventListener("dragenter", handleDragEnter);
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("dragleave", handleDragLeave);
    window.addEventListener("drop", handleDrop);
    return () => {
      window.removeEventListener("dragenter", handleDragEnter);
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("dragleave", handleDragLeave);
      window.removeEventListener("drop", handleDrop);
    };
  }, [activeTool, busy]);

  function handleFileSelection(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = "";
    handleSelectedFiles(selected);
  }

  function removeImage(id) {
    const removed = images.find((image) => image.id === id);
    if (removed) URL.revokeObjectURL(removed.previewUrl);
    if (preview?.file === removed?.file) closePreview();
    setImages((current) => current.filter((image) => image.id !== id));
    setOutput(null);
  }

  function reorderImages(reorderedImages) {
    setImages(reorderedImages);
    setOutput(null);
  }

  function reorderPdfFiles(reorderedFiles) {
    setPdfFiles(reorderedFiles);
    setOutput(null);
  }

  function clearImages() {
    images.forEach((image) => URL.revokeObjectURL(image.previewUrl));
    if (images.some((image) => image.file === preview?.file)) closePreview();
    setImages([]);
    setError("");
    setNotice("");
    setOutput(null);
    if (imageInputRef.current) imageInputRef.current.value = "";
  }

  async function createImagePdf() {
    if (!images.length) throw new Error("Tambahkan setidaknya satu gambar terlebih dahulu.");
    const { jsPDF } = await import("jspdf");
    let pdf;
    for (let index = 0; index < images.length; index += 1) {
      const bitmap = await createImageBitmap(images[index].file);
      try {
        const canvas = document.createElement("canvas");
        const rotation = images[index].rotation || 0;
        const isQuarterTurn = rotation % 180 !== 0;
        canvas.width = isQuarterTurn ? bitmap.height : bitmap.width;
        canvas.height = isQuarterTurn ? bitmap.width : bitmap.height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Browser tidak dapat memproses gambar.");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.translate(canvas.width / 2, canvas.height / 2);
        context.rotate((rotation * Math.PI) / 180);
        context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
        const orientation = canvas.width > canvas.height ? "landscape" : "portrait";
        if (index === 0) pdf = new jsPDF({ unit: "pt", format: "a4", orientation, compress: true });
        else pdf.addPage("a4", orientation);
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const margin = 24;
        const scale = Math.min((pageWidth - margin * 2) / canvas.width, (pageHeight - margin * 2) / canvas.height);
        const width = canvas.width * scale;
        const height = canvas.height * scale;
        pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", (pageWidth - width) / 2, (pageHeight - height) / 2, width, height);
      } finally {
        bitmap.close();
      }
    }
    return saveBlob(pdf.output("blob"), "gambar-gabungan.pdf");
  }

  async function mergePdfs() {
    if (pdfFiles.length < 2) throw new Error("Pilih setidaknya dua file PDF untuk digabungkan.");
    const [{ PDFDocument, degrees }, { jsPDF }, pdfjs] = await Promise.all([
      import("pdf-lib"),
      import("jspdf"),
      import("pdfjs-dist/legacy/build/pdf.mjs"),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    const merged = await PDFDocument.create();
    let hasEncryptedFile = false;

    for (const item of pdfFiles) {
      const { file, rotation } = item;
      let source;
      try {
        source = await PDFDocument.load(await file.arrayBuffer());
      } catch (loadError) {
        const message = loadError?.message || "format PDF tidak didukung";
        if (message.toLowerCase().includes("encrypted")) {
          hasEncryptedFile = true;
          break;
        }
        throw new Error(`${file.name}: PDF tidak dapat dibaca untuk digabungkan (${message}).`);
      }
      if (source.getPageCount() === 0) {
        throw new Error(`${file.name}: PDF tidak memiliki halaman yang dapat digabungkan.`);
      }
      const pages = await merged.copyPages(source, source.getPageIndices());
      pages.forEach((page) => {
        if (rotation) page.setRotation(degrees((page.getRotation().angle + rotation) % 360));
        merged.addPage(page);
      });
    }

    if (!hasEncryptedFile) {
      if (merged.getPageCount() === 0) throw new Error("Tidak ada halaman yang berhasil digabungkan.");
      const bytes = await merged.save({ useObjectStreams: true });
      return saveBlob(new Blob([bytes], { type: "application/pdf" }), "gabungan.pdf");
    }

    // pdf-lib tidak dapat menyalin isi PDF terenkripsi walaupun pemeriksaannya
    // diabaikan. Fallback ini merender seluruh halaman menjadi gambar agar file
    // terenkripsi tetap dapat digabungkan tanpa menghasilkan halaman kosong.
    let rasterizedPdf;
    for (const item of pdfFiles) {
      const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await item.file.arrayBuffer()) });
      let pdfDocument;
      try {
        pdfDocument = await loadingTask.promise;
        for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
          const page = await pdfDocument.getPage(pageNumber);
          const scale = 1.5;
          const viewport = page.getViewport({ scale, rotation: page.rotate + item.rotation });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d", { alpha: false });
          if (!context) throw new Error("Browser tidak dapat memproses halaman PDF.");
          await page.render({ canvasContext: context, viewport, background: "#fff" }).promise;
          const pageWidth = viewport.width / scale;
          const pageHeight = viewport.height / scale;
          if (!rasterizedPdf) rasterizedPdf = new jsPDF({ unit: "pt", format: [pageWidth, pageHeight], compress: true });
          else rasterizedPdf.addPage([pageWidth, pageHeight]);
          rasterizedPdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pageWidth, pageHeight, undefined, "FAST");
          canvas.width = 0;
          canvas.height = 0;
        }
      } catch (renderError) {
        const message = renderError?.message || "PDF tidak dapat dirender";
        if (renderError?.name === "PasswordException" || message.toLowerCase().includes("password")) {
          throw new Error(`${item.file.name}: PDF membutuhkan password. Masukkan password atau gunakan PDF tanpa password.`);
        }
        throw new Error(`${item.file.name}: PDF terenkripsi tidak dapat diproses (${message}).`);
      } finally {
        await (pdfDocument?.destroy() || loadingTask.destroy());
      }
    }
    if (!rasterizedPdf) throw new Error("Tidak ada halaman yang berhasil digabungkan.");
    setNotice("PDF terenkripsi berhasil digabungkan melalui mode kompatibilitas. Teks pada halaman menjadi gambar.");
    return saveBlob(rasterizedPdf.output("blob"), "gabungan.pdf");
  }

  async function splitPdf() {
    if (!selectedFile) throw new Error("Pilih file PDF terlebih dahulu.");
    const pagesToSplit = splitPages.filter((page) => page.selected);
    if (!pagesToSplit.length) throw new Error("Pilih setidaknya satu halaman untuk diunduh.");
    if (splitLoading) throw new Error("Tunggu sampai pratinjau semua halaman selesai dimuat.");
    const { PDFDocument, degrees } = await import("pdf-lib");
    const source = await PDFDocument.load(await selectedFile.arrayBuffer());
    const result = await PDFDocument.create();
    for (const splitPage of pagesToSplit) {
      const [page] = await result.copyPages(source, [splitPage.sourcePageIndex]);
      if (splitPage.rotation) page.setRotation(degrees((page.getRotation().angle + splitPage.rotation) % 360));
      result.addPage(page);
    }
    const bytes = await result.save({ useObjectStreams: true });
    return saveBlob(new Blob([bytes], { type: "application/pdf" }), `${getBaseName(selectedFile.name)}-halaman.pdf`);
  }

  async function compressPdf() {
    if (!selectedFile) throw new Error("Pilih file PDF terlebih dahulu.");
    const result = currentCompressionPreview?.status === "ready"
      ? currentCompressionPreview.result
      : await createCompressionPreview(selectedFile, activeFile.rotation, quality);
    if (!result) throw new Error("Pratinjau kompresi belum siap. Coba lagi.");

    setNotice(result.reduced
      ? `Ukuran berkurang ${result.percent}%. Halaman diraster sehingga teks tidak dapat dipilih.`
      : result.preserveOriginal
        ? "Kualitas ini tidak mengecilkan file, jadi PDF asli dipertahankan tanpa perubahan."
        : "Rotasi diterapkan. Halaman diraster sehingga teks tidak dapat dipilih.");
    return saveBlob(result.blob, `${getBaseName(selectedFile.name)}-compressed.pdf`);
  }

  async function convertPdfToWord() {
    if (!selectedFile) throw new Error("Pilih file PDF terlebih dahulu.");
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await selectedFile.arrayBuffer()) }).promise;
    const pageTexts = [];
    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        let line = "";
        const lines = [];
        for (const item of content.items) {
          if (!("str" in item)) continue;
          line += `${line ? " " : ""}${item.str}`;
          if (item.hasEOL) {
            lines.push(line);
            line = "";
          }
        }
        if (line) lines.push(line);
        pageTexts.push(lines.join("\n"));
      }
    } finally {
      await pdf.destroy();
    }
    const { Document, Packer, Paragraph, TextRun } = await import("docx");
    const children = [];
    pageTexts.forEach((text, pageIndex) => {
      const lines = text.split(/\r?\n/);
      (lines.length ? lines : [""]).forEach((line, lineIndex) => {
        children.push(new Paragraph({
          pageBreakBefore: pageIndex > 0 && lineIndex === 0,
          children: [new TextRun(line || " ")],
        }));
      });
    });
    const word = new Document({ sections: [{ children }] });
    const blob = await Packer.toBlob(word);
    setNotice("Teks berhasil diekstrak. Tata letak asli PDF tidak dipertahankan.");
    const previewText = pageTexts.join("\n\n");
    const result = saveBlob(blob, `${getBaseName(selectedFile.name)}.docx`);
    result.previewText = previewText.slice(0, 20000);
    result.previewTextTruncated = previewText.length > 20000;
    return result;
  }

  async function convertWordToPdf() {
    if (!selectedFile) throw new Error("Pilih dokumen Word terlebih dahulu.");
    const [{ jsPDF }, mammoth] = await Promise.all([
      import("jspdf"),
      import("mammoth"),
    ]);
    const { value: text } = await mammoth.extractRawText({ arrayBuffer: await selectedFile.arrayBuffer() });
    if (!text.trim()) throw new Error("Dokumen Word tidak berisi teks yang dapat dikonversi.");
    const { PDFDocument, degrees } = await import("pdf-lib");
    const pdf = new jsPDF({
      unit: "pt",
      format: "a4",
      orientation: "portrait",
      compress: true,
    });
    const margin = 48;
    const lineHeight = 16;
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    let y = margin;
    for (const paragraph of text.split(/\r?\n/)) {
      const lines = paragraph ? pdf.splitTextToSize(paragraph, pageWidth - margin * 2) : [""];
      for (const line of lines) {
        if (y + lineHeight > pageHeight - margin) {
          pdf.addPage();
          y = margin;
        }
        pdf.text(line, margin, y);
        y += lineHeight;
      }
      y += 6;
    }
    setNotice("Teks berhasil dikonversi. Gambar dan tata letak asli dokumen Word tidak dipertahankan.");
    const generated = await PDFDocument.load(pdf.output("arraybuffer"));
    if (activeFile.rotation) {
      generated.getPages().forEach((page) => {
        page.setRotation(degrees((page.getRotation().angle + activeFile.rotation) % 360));
      });
    }
    return saveBlob(new Blob([await generated.save()], { type: "application/pdf" }), `${getBaseName(selectedFile.name)}.pdf`);
  }

  async function createCurrentToolOutput() {
    if (activeTool === "image") return createImagePdf();
    if (activeTool === "merge") return mergePdfs();
    if (activeTool === "split") return splitPdf();
    if (activeTool === "compress") return compressPdf();
    if (activeTool === "pdf-to-word") return convertPdfToWord();
    return convertWordToPdf();
  }

  async function previewCurrentTool() {
    if (currentOperationPreview?.status === "ready") {
      setOperationPreview((current) => current?.key === operationPreviewKey
        ? { ...current, isOpen: true }
        : current);
      return;
    }

    const key = operationPreviewKey;
    setBusy(true);
    setError("");
    setNotice("");
    setOperationPreview({ key, status: "loading", isOpen: true });
    try {
      const result = await createCurrentToolOutput();
      setOperationPreview({ key, status: "ready", result, isOpen: true });
    } catch (previewError) {
      console.error("Pratinjau hasil dokumen gagal dibuat.", previewError);
      setOperationPreview({
        key,
        status: "error",
        isOpen: true,
        error: previewError.message || "Pratinjau hasil tidak dapat dibuat. Periksa file lalu coba lagi.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function runCurrentTool() {
    const cachedResult = currentOperationPreview?.status === "ready"
      ? currentOperationPreview.result
      : null;
    setBusy(true);
    setError("");
    setNotice("");
    setOutput(null);
    setOutputBaseName("");
    setOperationPreview(null);
    try {
      const result = cachedResult
        ? saveBlob(cachedResult.blob, cachedResult.name)
        : await createCurrentToolOutput();
      setOutput(result);
      setOutputBaseName(getOutputNameParts(result.name).baseName);
      setNotice((current) => current || "Selesai. File diproses di browser Anda.");
    } catch (conversionError) {
      console.error("Pemrosesan dokumen gagal.", conversionError);
      setError(conversionError.message || "Dokumen tidak dapat diproses. Pastikan format file valid dan coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  async function saveOutputToChosenFolder() {
    if (!output || savingOutput) return;
    setError("");
    setNotice("");

    if (typeof window.showSaveFilePicker !== "function") {
      setError("Browser ini belum mendukung pemilihan folder. Gunakan tombol Unduh ke Downloads.");
      return;
    }

    const extension = getOutputNameParts(output.name).extension.toLowerCase();
    const fileName = `${sanitizeOutputName(outputBaseName) || "dokumen"}${extension}`;
    const mimeType = output.blob.type || "application/octet-stream";

    setSavingOutput(true);
    try {
      const fileHandle = await window.showSaveFilePicker({
        suggestedName: fileName,
        types: [{
          description: `${extension.slice(1).toUpperCase() || "File"} file`,
          accept: { [mimeType]: [extension] },
        }],
      });
      const writable = await fileHandle.createWritable();
      await writable.write(output.blob);
      await writable.close();
      setNotice(`File berhasil disimpan: ${fileHandle.name}`);
    } catch (saveError) {
      if (saveError.name !== "AbortError") {
        console.error("File tidak dapat disimpan ke folder yang dipilih.", saveError);
        setError(saveError.message || "File tidak dapat disimpan ke folder yang dipilih.");
      }
    } finally {
      setSavingOutput(false);
    }
  }

  const imageDropZone = (
    <FileDropZone
      inputRef={imageInputRef}
      accept={TOOLS.find((tool) => tool.id === "image").accept}
      multiple
      title="Tambah gambar ke PDF"
      formats="JPG, PNG, WebP, GIF, atau BMP · Maks. 40 MB per gambar, 100 MB total"
      compact={images.length > 0}
      dragging={draggingFiles}
      disabled={busy}
      onFiles={handleSelectedFiles}
      onDragStateChange={updateDraggingFiles}
    />
  );
  const documentDropZone = (
    <FileDropZone
      inputRef={fileInputRef}
      accept={currentTool.accept}
      multiple={Boolean(currentTool.multiple)}
      title={activeTool === "merge" ? "Tambah file PDF" : "Pilih file untuk diproses"}
      formats={activeTool === "merge"
        ? "File PDF · Maks. 40 MB per file"
        : activeTool === "word-to-pdf"
          ? "Dokumen Word .docx · Maks. 40 MB"
          : "File PDF · Maks. 40 MB"}
      compact={(activeTool === "merge" && pdfFiles.length > 0) || (activeTool !== "merge" && selectedFiles.length > 0)}
      dragging={draggingFiles}
      disabled={busy}
      onFiles={handleSelectedFiles}
      onDragStateChange={updateDraggingFiles}
    />
  );
  const renderAddFilesButton = (inputRef, label) => (
    <button
      className="document-add-files-button"
      type="button"
      onClick={() => inputRef.current?.click()}
      disabled={busy}
    >
      <Icon name="plus" size={15} />
      {label}
    </button>
  );

  return (
    <main className="app-shell">
      <AppHeader />
      <div className="page-content document-tools-page">
        <section className="page-intro">
          <div>
            <p className="page-eyebrow"><span />Produktivitas</p>
            <h1>Dokumen <em>Tools.</em></h1>
            <p className="page-subtitle">Kelola PDF dan gambar langsung di browser. File Anda tidak diunggah ke server.</p>
          </div>
        </section>

        <div className="document-tools-workspace">
          <section className="document-tool-panel" aria-labelledby="document-tool-title">
          <div className="document-tool-panel-heading">
            <div>
              <p className="form-kicker">ALAT DOKUMEN</p>
              <h2 id="document-tool-title">{currentTool.title}</h2>
              <p>{currentTool.description}</p>
            </div>
          </div>

          {draggingFiles && (
            <div className="document-page-drop-overlay" role="status" aria-live="polite">
              <div>
                <Icon name="plus" size={26} />
                <strong>Lepaskan file di mana saja untuk menambahkan</strong>
                <span>File akan ditambahkan ke {currentTool.title}.</span>
              </div>
            </div>
          )}

          {activeTool === "image" ? (
            images.length === 0 ? imageDropZone : (
              <div className="document-file-board">
                <div className="document-file-list-heading">
                  <strong>{images.length} gambar dipilih</strong>
                  <span className="document-order-hint">Seret kartu untuk mengubah urutan gambar.</span>
                  <button className="document-text-button" type="button" onClick={clearImages} disabled={busy}>Hapus semua</button>
                </div>
                <div className="document-file-board-grid">
                  <ReorderableList
                    className="document-image-grid"
                    items={images}
                    onReorder={reorderImages}
                    disabled={busy}
                    showOrderControls={false}
                    renderItem={(image, index, { moveItem }) => (
                      <div className="document-image-item">
                        <img
                          src={image.previewUrl}
                          alt={`Pratinjau gambar ${index + 1}`}
                          style={{ transform: `rotate(${image.rotation}deg)` }}
                        />
                        <div className="document-image-actions">
                          <button type="button" onClick={() => moveItem(index, index - 1)} disabled={busy || index === 0} aria-label={`Pindahkan ${image.file.name} ke atas`} data-tooltip="Pindahkan ke atas">
                            <Icon name="sortUp" size={15} />
                          </button>
                          <button type="button" onClick={() => moveItem(index, index + 1)} disabled={busy || index === images.length - 1} aria-label={`Pindahkan ${image.file.name} ke bawah`} data-tooltip="Pindahkan ke bawah">
                            <Icon name="sortDown" size={15} />
                          </button>
                          <button type="button" onClick={() => openFilePreview(image.file, image.rotation, { type: "image", id: image.id })} disabled={busy} aria-label={`Pratinjau ${image.file.name}`} data-tooltip="Lihat pratinjau">
                            <Icon name="eye" size={15} />
                          </button>
                          <button type="button" onClick={() => rotateImage(image.id)} disabled={busy} aria-label={`Putar ${image.file.name}`} data-tooltip="Putar 90° searah jarum jam">
                            <Icon name="rotateClockwise" size={15} />
                          </button>
                          <button type="button" onClick={() => duplicateImage(image)} disabled={busy} aria-label={`Duplikat ${image.file.name}`} data-tooltip="Duplikat file">
                            <Icon name="duplicate" size={15} />
                          </button>
                          <button type="button" onClick={() => removeImage(image.id)} disabled={busy} aria-label={`Hapus ${image.file.name}`} data-tooltip="Hapus file">
                            <Icon name="trash" size={15} />
                          </button>
                        </div>
                        <div className="document-image-item-meta">
                          <span title={image.file.name}>{image.file.name}</span>
                          <small>Urutan {index + 1} · Rotasi {image.rotation}°</small>
                        </div>
                      </div>
                    )}
                  />
                  {imageDropZone}
                </div>
                <p className="document-order-hint">Paste gambar dengan Ctrl+V untuk menambahkan langsung dari clipboard.</p>
              </div>
            )
          ) : (
            <>
              {activeTool === "merge" ? (
                pdfFiles.length === 0 ? documentDropZone : (
                  <div className="document-file-board">
                    <div className="document-file-list-heading">
                      <strong>{pdfFiles.length} file PDF dipilih</strong>
                      <span className="document-order-hint">Seret kartu untuk mengubah urutan file.</span>
                      <button className="document-text-button" type="button" onClick={clearPdfFiles} disabled={busy}>Hapus semua</button>
                    </div>
                    <div className="document-file-board-grid">
                      <ReorderableList
                        className="document-pdf-grid"
                        items={pdfFiles}
                        onReorder={reorderPdfFiles}
                        disabled={busy}
                        showOrderControls={false}
                        renderItem={(item, index, { moveItem }) => (
                          <div className="document-pdf-card">
                            <FilePagePreview
                              item={item}
                              thumbnail={fileThumbnails[item.id]}
                              rotation={item.rotation}
                              onPreview={() => openFilePreview(item.file, item.rotation, { type: "pdf", id: item.id })}
                              disabled={busy}
                              actions={(
                                <>
                                  <button type="button" onClick={() => moveItem(index, index - 1)} disabled={busy || index === 0} aria-label={`Pindahkan ${item.file.name} ke atas`} data-tooltip="Pindahkan ke atas">
                                    <Icon name="sortUp" size={15} />
                                  </button>
                                  <button type="button" onClick={() => moveItem(index, index + 1)} disabled={busy || index === pdfFiles.length - 1} aria-label={`Pindahkan ${item.file.name} ke bawah`} data-tooltip="Pindahkan ke bawah">
                                    <Icon name="sortDown" size={15} />
                                  </button>
                                  <button type="button" onClick={() => openFilePreview(item.file, item.rotation, { type: "pdf", id: item.id })} disabled={busy} aria-label={`Pratinjau ${item.file.name}`} data-tooltip="Lihat pratinjau">
                                    <Icon name="eye" size={15} />
                                  </button>
                                  <button type="button" onClick={() => rotatePdfFile(item.id)} disabled={busy} aria-label={`Putar ${item.file.name}`} data-tooltip="Putar 90° searah jarum jam">
                                    <Icon name="rotateClockwise" size={15} />
                                  </button>
                                  <button type="button" onClick={() => duplicatePdfFile(item)} disabled={busy} aria-label={`Duplikat ${item.file.name}`} data-tooltip="Duplikat file">
                                    <Icon name="duplicate" size={15} />
                                  </button>
                                  <button type="button" onClick={() => removePdfFileById(item.id)} disabled={busy} aria-label={`Hapus ${item.file.name}`} data-tooltip="Hapus file">
                                    <Icon name="trash" size={15} />
                                  </button>
                                </>
                              )}
                            />
                            <div className="document-pdf-card-meta">
                              <span title={item.file.name}>{item.file.name}</span>
                              <small>
                                PDF · Urutan {index + 1} · Rotasi {item.rotation}°
                                {fileThumbnails[item.id]?.pageCount ? ` · ${fileThumbnails[item.id].pageCount} halaman` : ""}
                              </small>
                            </div>
                          </div>
                        )}
                      />
                      {documentDropZone}
                    </div>
                  </div>
                )
              ) : selectedFiles.length === 0 ? documentDropZone : null}
              {activeTool === "split" ? (
                <div className="document-file-board document-split-board">
                  <div className="document-file-list-heading">
                    <strong>{selectedFiles.length ? "File PDF" : "Belum ada file PDF"}</strong>
                    <span className="document-order-hint">Unggah satu atau beberapa PDF, lalu pilih file untuk mengatur halamannya.</span>
                    {selectedFiles.length > 0 && renderAddFilesButton(fileInputRef, "Tambah file")}
                  </div>
                  {selectedFiles.length > 0 && (
                    <div className="document-split-sources">
                      {selectedFiles.map((item, index) => (
                        <div
                          className={`document-split-source${activeFileId === item.id ? " is-active" : ""}`}
                          key={item.id}
                        >
                          <button
                            type="button"
                            className="document-split-source-select"
                            onClick={() => setActiveFileId(item.id)}
                            disabled={busy || splitLoading}
                            aria-pressed={activeFileId === item.id}
                            title={`Tampilkan halaman dari ${item.file.name}`}
                          >
                            <Icon name="documents" size={17} />
                            <span title={item.file.name}>{item.file.name}</span>
                            <small>{index + 1}</small>
                          </button>
                          <button
                            type="button"
                            className="document-split-source-remove"
                            onClick={() => removeSelectedFileById(item.id)}
                            disabled={busy}
                            aria-label={`Hapus ${item.file.name}`}
                            title="Hapus file PDF"
                          >
                            <Icon name="trash" size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {selectedFile && (
                    <>
                      <div className="document-file-list-heading document-split-pages-heading">
                        <strong>
                          {splitLoading
                            ? `Memuat halaman ${splitProgress.current} dari ${splitProgress.total || "..."}`
                            : `${splitPages.filter((page) => page.selected).length} dari ${splitPages.length} halaman dipilih`}
                        </strong>
                        <span className="document-order-hint">
                          Seret kartu untuk mengubah urutan halaman dalam hasil PDF.
                        </span>
                        <div className="document-split-page-controls">
                          <button type="button" onClick={() => selectAllSplitPages(true)} disabled={busy || splitLoading || !splitPages.length}>
                            Pilih semua
                          </button>
                          <button type="button" onClick={() => selectAllSplitPages(false)} disabled={busy || splitLoading || !splitPages.length}>
                            Hapus pilihan
                          </button>
                          <button type="button" onClick={restoreSplitPages} disabled={busy || splitLoading || !splitSourcePages.length}>
                            Pulihkan halaman
                          </button>
                        </div>
                      </div>
                      {splitLoading && (
                        <div className="document-split-loading" role="status">
                          <span className="document-split-loading-spinner" />
                          <span>Membuat pratinjau halaman PDF...</span>
                        </div>
                      )}
                      {splitPages.length > 0 && (
                        <ReorderableList
                          className="document-split-page-grid"
                          items={splitPages}
                          onReorder={reorderSplitPages}
                          disabled={busy || splitLoading}
                          showOrderControls={false}
                          renderItem={(page) => (
                            <article className={`document-split-page-card${page.selected ? "" : " is-excluded"}`}>
                              <div className="document-split-page-preview">
                                <img
                                  src={page.previewUrl}
                                  alt={`Pratinjau halaman ${page.pageNumber}`}
                                  style={{ transform: `rotate(${page.rotation}deg)` }}
                                />
                                <div className="document-image-actions">
                                  <button
                                    type="button"
                                    onClick={() => previewSplitPage(page)}
                                    disabled={busy}
                                    aria-label={`Pratinjau halaman ${page.pageNumber}`}
                                    data-tooltip="Lihat halaman"
                                  >
                                    <Icon name="eye" size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => rotateSplitPage(page.id)}
                                    disabled={busy}
                                    aria-label={`Putar halaman ${page.pageNumber}`}
                                    data-tooltip="Putar 90° searah jarum jam"
                                  >
                                    <Icon name="rotateClockwise" size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => duplicateSplitPage(page)}
                                    disabled={busy || splitLoading}
                                    aria-label={`Duplikat halaman ${page.pageNumber}`}
                                    data-tooltip="Duplikat halaman"
                                  >
                                    <Icon name="duplicate" size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeSplitPage(page.id)}
                                    disabled={busy}
                                    aria-label={`Hapus halaman ${page.pageNumber}`}
                                    data-tooltip="Hapus halaman"
                                  >
                                    <Icon name="trash" size={15} />
                                  </button>
                                </div>
                              </div>
                              <label className="document-split-page-meta">
                                <input
                                  type="checkbox"
                                  checked={page.selected}
                                  onChange={() => toggleSplitPage(page.id)}
                                  disabled={busy}
                                  aria-label={`Sertakan halaman ${page.pageNumber}`}
                                />
                                <span>Halaman {page.pageNumber}</span>
                                {page.rotation !== 0 && <small>{page.rotation}°</small>}
                              </label>
                            </article>
                          )}
                        />
                      )}
                    </>
                  )}
                </div>
              ) : activeTool !== "merge" && selectedFiles.length > 0 && (
                <div className="document-file-board">
                  <div className="document-file-list-heading">
                    <strong>{selectedFiles.length} file dipilih</strong>
                    <span className="document-order-hint">Pilih file yang akan diproses.</span>
                  </div>
                  <div className="document-file-board-grid">
                    {selectedFiles.map((item) => (
                      <article
                        key={item.id}
                        className={`document-single-file-card${activeFileId === item.id ? " is-active" : ""}`}
                      >
                        <FilePagePreview
                          item={item}
                          thumbnail={fileThumbnails[item.id]}
                          rotation={item.rotation}
                          onPreview={() => {
                            setActiveFileId(item.id);
                            void openFilePreview(item.file, item.rotation, { type: "single", id: item.id });
                          }}
                          disabled={busy}
                          actions={(
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveFileId(item.id);
                                  void openFilePreview(item.file, item.rotation, { type: "single", id: item.id });
                                }}
                                disabled={busy}
                                aria-label={`Pratinjau ${item.file.name}`}
                                data-tooltip="Lihat pratinjau"
                              >
                                <Icon name="eye" size={15} />
                              </button>
                              <button type="button" onClick={() => rotateSelectedFile(item.id)} disabled={busy} aria-label={`Putar ${item.file.name}`} data-tooltip="Putar 90° searah jarum jam">
                                <Icon name="rotateClockwise" size={15} />
                              </button>
                              <button type="button" onClick={() => duplicateSelectedFile(item)} disabled={busy} aria-label={`Duplikat ${item.file.name}`} data-tooltip="Duplikat file">
                                <Icon name="duplicate" size={15} />
                              </button>
                              <button type="button" onClick={() => removeSelectedFileById(item.id)} disabled={busy} aria-label={`Hapus ${item.file.name}`} data-tooltip="Hapus file">
                                <Icon name="trash" size={15} />
                              </button>
                            </>
                          )}
                        />
                        <div className="document-pdf-card-meta">
                          <span title={item.file.name}>{item.file.name}</span>
                          <small>{isPdf(item.file) ? "PDF" : "Dokumen Word"} · Rotasi {item.rotation}°{fileThumbnails[item.id]?.pageCount ? ` · ${fileThumbnails[item.id].pageCount} halaman` : ""}</small>
                        </div>
                        <button
                          type="button"
                          className="document-select-file-button"
                          onClick={() => setActiveFileId(item.id)}
                          disabled={busy || activeFileId === item.id}
                          aria-pressed={activeFileId === item.id}
                        >
                          {activeFileId === item.id ? "Dipilih untuk diproses" : "Pilih untuk diproses"}
                        </button>
                      </article>
                    ))}
                    {documentDropZone}
                  </div>
                  {activeTool === "pdf-to-word" && selectedFile && activeFile.rotation !== 0 && (
                    <p className="document-order-hint">Rotasi PDF digunakan untuk pratinjau; hasil Word berisi teks saja.</p>
                  )}
                  {activeTool === "word-to-pdf" && selectedFile && activeFile.rotation !== 0 && (
                    <p className="document-order-hint">Rotasi dokumen Word diterapkan pada orientasi halaman PDF hasil konversi.</p>
                  )}
                </div>
              )}
              {activeTool === "compress" && selectedFile && (
                <section className="document-compression-panel" aria-label="Pengaturan kompresi">
                  <div className="document-option-field document-quality-field">
                    <span className="document-compression-heading">Pilih tingkat kompresi</span>
                    <div className="document-compression-presets" role="radiogroup" aria-label="Tingkat kompresi">
                      {COMPRESSION_PRESETS.map((preset) => (
                        <label className={`document-compression-preset${compressionMode === preset.id ? " is-selected" : ""}`} key={preset.id}>
                          <input
                            type="radio"
                            name="compression-quality"
                            value={preset.id}
                            checked={compressionMode === preset.id}
                            onChange={() => {
                              setCompressionMode(preset.id);
                              setQuality(preset.quality);
                            }}
                            disabled={busy}
                          />
                          <span className="document-compression-preset-copy">
                            <strong>{preset.title}</strong>
                            <small>{preset.description}</small>
                          </span>
                          <span className="document-compression-preset-value">{preset.quality}%</span>
                        </label>
                      ))}
                      <label className={`document-compression-preset${compressionMode === "custom" ? " is-selected" : ""}`}>
                        <input
                          type="radio"
                          name="compression-quality"
                          value="custom"
                          checked={compressionMode === "custom"}
                          onChange={() => setCompressionMode("custom")}
                          disabled={busy}
                        />
                        <span className="document-compression-preset-copy">
                          <strong>Kustom</strong>
                          <small>Atur kualitas gambar sesuai kebutuhan.</small>
                        </span>
                        <span className="document-compression-preset-value">{compressionMode === "custom" ? `${quality}%` : "Atur"}</span>
                      </label>
                    </div>
                    {compressionMode === "custom" && (
                      <label className="document-custom-quality">
                        <span>Kualitas gambar: <strong>{quality}%</strong></span>
                        <input
                          type="range"
                          min="35"
                          max="90"
                          value={quality}
                          onChange={(event) => setQuality(Number(event.target.value))}
                          disabled={busy}
                        />
                        <small>Nilai lebih rendah biasanya menghasilkan file lebih kecil. Halaman PDF akan menjadi gambar.</small>
                      </label>
                    )}
                  </div>

                  <div className="document-compression-sizes" aria-live="polite">
                    <div>
                      <span>Ukuran file asli</span>
                      <strong>{formatFileSize(selectedFile.size)}</strong>
                    </div>
                    <div>
                      <span>Perkiraan ukuran hasil</span>
                      <strong>
                        {currentCompressionPreview?.status === "ready"
                          ? formatFileSize(currentCompressionPreview.result.blob.size)
                          : currentCompressionPreview?.status === "error"
                            ? "Tidak tersedia"
                            : "Menghitung..."}
                      </strong>
                    </div>
                    {currentCompressionPreview?.status === "ready" && (
                      <p className={currentCompressionPreview.result.reduced ? "is-smaller" : "is-not-smaller"}>
                        {currentCompressionPreview.result.reduced
                          ? `Berkurang sekitar ${currentCompressionPreview.result.percent}%`
                          : currentCompressionPreview.result.preserveOriginal
                            ? "Tidak lebih kecil; file asli akan dipertahankan"
                            : "Ukuran tidak berkurang; rotasi tetap diterapkan"}
                      </p>
                    )}
                    {currentCompressionPreview?.status === "error" && (
                      <p className="is-preview-error" role="alert">{currentCompressionPreview.error}</p>
                    )}
                  </div>

                  <div className="document-compression-preview">
                    <div className="document-compression-preview-card">
                      <span className="document-compression-preview-label">Sebelum</span>
                      {fileThumbnails[activeFile.id]?.type === "pdf" && (
                        <img src={fileThumbnails[activeFile.id].src} alt="Pratinjau halaman pertama PDF asli" />
                      )}
                      <strong>PDF asli</strong>
                      <small>{formatFileSize(selectedFile.size)}</small>
                    </div>
                    <div className="document-compression-preview-card">
                      <span className="document-compression-preview-label">Sesudah</span>
                      {currentCompressionPreview?.status === "ready" && (
                        <img
                          src={currentCompressionPreview.result.preserveOriginal
                            ? fileThumbnails[activeFile.id]?.src
                            : currentCompressionPreview.result.firstPagePreview}
                          alt="Pratinjau halaman pertama hasil kompresi"
                        />
                      )}
                      {currentCompressionPreview?.status !== "ready" && (
                        <span className="document-compression-preview-status">
                          {currentCompressionPreview?.status === "error"
                            ? "Pratinjau gagal dibuat"
                            : "Menyiapkan pratinjau..."}
                        </span>
                      )}
                      <strong>Hasil simulasi</strong>
                      <small>
                        {currentCompressionPreview?.status === "ready"
                          ? formatFileSize(currentCompressionPreview.result.blob.size)
                          : "Ukuran akan tampil di sini"}
                      </small>
                    </div>
                  </div>
                </section>
              )}
              {activeTool === "pdf-to-word" && (
                <p className="document-conversion-note">Hanya teks yang dapat diekstrak. Tata letak dan gambar PDF tidak dipertahankan.</p>
              )}
              {activeTool === "word-to-pdf" && (
                <p className="document-conversion-note">Teks akan dikonversi; gambar, tabel, dan tata letak Word tidak dipertahankan.</p>
              )}
            </>
          )}

          {activeTool !== "compress" && canPreviewOperation && (
            <div className="document-operation-preview-action">
              <button
                type="button"
                className="document-process-button"
                onClick={() => void previewCurrentTool()}
                disabled={busy}
                aria-busy={currentOperationPreview?.status === "loading"}
              >
                <Icon name="eye" size={16} />
                {currentOperationPreview?.status === "loading"
                  ? "Menyusun pratinjau..."
                  : currentOperationPreview?.status === "error"
                    ? "Coba lagi pratinjau"
                    : "Pratinjau hasil"}
              </button>
              <small>
                {activeTool === "pdf-to-word"
                  ? "Tampilkan teks yang akan diekstrak sebelum membuat dokumen Word."
                  : "Periksa hasil PDF terlebih dahulu. Pratinjau ini dipakai ulang saat Anda memproses file."}
              </small>
            </div>
          )}

          {error && <p className="document-message is-error" role="alert">{error}</p>}
          {notice && <p className="document-message" role="status">{notice}</p>}
          <div className="document-result-actions">
            {output && (
              <>
                <label className="document-output-name">
                  <span>Nama file</span>
                  <span className="document-output-name-input">
                    <input
                      type="text"
                      value={outputBaseName}
                      onChange={(event) => setOutputBaseName(event.target.value)}
                      aria-label="Nama file hasil"
                    />
                    <small>{getOutputNameParts(output.name).extension}</small>
                  </span>
                </label>
                <a
                  className="document-download-button"
                  href={output.url}
                  download={`${sanitizeOutputName(outputBaseName) || "dokumen"}${getOutputNameParts(output.name).extension}`}
                >
                  <Icon name="download" size={17} /> Unduh ke Downloads
                </a>
                <button
                  type="button"
                  className="document-download-button document-save-location-button"
                  onClick={() => void saveOutputToChosenFolder()}
                  disabled={savingOutput}
                  aria-busy={savingOutput}
                >
                  <Icon name="folder" size={17} />
                  {savingOutput ? "Menyimpan..." : "Pilih folder"}
                </button>
              </>
            )}
            <button
              type="button"
              className="document-process-button"
              onClick={runCurrentTool}
              aria-busy={busy}
              disabled={busy || (
                activeTool === "image"
                  ? images.length === 0
                  : activeTool === "merge"
                    ? pdfFiles.length < 2
                    : activeTool === "split"
                      ? !selectedFile || splitLoading || !splitPages.some((page) => page.selected)
                      : activeTool === "compress"
                        ? !selectedFile || !currentCompressionPreview || currentCompressionPreview.status === "loading"
                        : !selectedFile
              )}
            >
              {busy ? "Memproses..." : currentTool.title}
            </button>
          </div>
          <p className="document-privacy-note">Pemrosesan dilakukan secara lokal di browser. Maksimal ukuran file 40 MB.</p>
          </section>
        </div>
      </div>
      <AppFooter />
      {preview && (
        <div className="document-preview-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closePreview();
        }}>
          <section className="document-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="document-preview-title">
            <header className="document-preview-header">
              <div>
                <p className="form-kicker">PRATINJAU FILE</p>
                <h2 id="document-preview-title">{preview.file.name}</h2>
              </div>
              <button type="button" className="document-preview-close" onClick={rotatePreview} aria-label={`Putar pratinjau ${preview.file.name}`} title="Putar pratinjau" data-tooltip="Putar pratinjau">
                <Icon name="rotateClockwise" size={18} />
              </button>
              <button type="button" className="document-preview-close" onClick={closePreview} aria-label="Tutup pratinjau" title="Tutup pratinjau" data-tooltip="Tutup pratinjau">
                <Icon name="close" size={20} />
              </button>
            </header>
            <div className="document-preview-content">
              {preview.loading ? (
                <p className="document-preview-state" role="status">Memuat pratinjau dokumen...</p>
              ) : preview.error ? (
                <p className="document-preview-state is-error" role="alert">{preview.error}</p>
              ) : preview.pageImage ? (
                <div className="document-preview-image-wrap">
                  <img
                    className="document-preview-image"
                    src={preview.url}
                    alt={`Pratinjau halaman PDF ${preview.rotateTarget?.pageNumber || ""}`}
                    style={{ transform: `rotate(${preview.rotation}deg)` }}
                  />
                </div>
              ) : isPdf(preview.file) ? (
                <iframe
                  className="document-preview-pdf"
                  src={preview.url}
                  title={`Pratinjau PDF ${preview.file.name}`}
                  style={{ transform: `rotate(${preview.rotation}deg)` }}
                />
              ) : isImage(preview.file) ? (
                <div className="document-preview-image-wrap">
                  <img
                    className="document-preview-image"
                    src={preview.url}
                    alt={`Pratinjau ${preview.file.name}`}
                    style={{ transform: `rotate(${preview.rotation}deg)` }}
                  />
                </div>
              ) : (
                <>
                  <p className="document-preview-note">Pratinjau teks dari dokumen Word. Tata letak asli tidak ditampilkan.</p>
                  <pre className="document-preview-word" style={{ transform: `rotate(${preview.rotation}deg)` }}>
                    {preview.text || "Dokumen ini tidak memiliki teks yang dapat ditampilkan."}
                  </pre>
                </>
              )}
            </div>
          </section>
        </div>
      )}
      {operationPreview && operationPreview.isOpen !== false && (
        <div className="document-preview-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setOperationPreview((current) => current ? { ...current, isOpen: false } : current);
          }
        }}>
          <section className="document-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="document-operation-preview-title">
            <header className="document-preview-header">
              <div>
                <p className="form-kicker">PRATINJAU HASIL</p>
                <h2 id="document-operation-preview-title">
                  {operationPreview.status === "ready" ? operationPreview.result.name : currentTool.title}
                </h2>
              </div>
              <button
                type="button"
                className="document-preview-close"
                onClick={() => setOperationPreview((current) => current ? { ...current, isOpen: false } : current)}
                aria-label="Tutup pratinjau hasil"
                title="Tutup pratinjau hasil"
              >
                <Icon name="close" size={20} />
              </button>
            </header>
            <div className="document-preview-content document-operation-preview-content">
              {operationPreview.status === "loading" ? (
                <p className="document-preview-state" role="status">Menyusun hasil untuk pratinjau...</p>
              ) : operationPreview.status === "error" ? (
                <p className="document-preview-state is-error" role="alert">{operationPreview.error}</p>
              ) : (
                <>
                  <p className="document-operation-preview-size">
                    {operationPreview.result.name} · {formatFileSize(operationPreview.result.blob.size)}
                  </p>
                  {operationPreview.result.previewText !== undefined ? (
                    <div className="document-operation-preview-text-wrap">
                      <p className="document-preview-note">
                        Pratinjau teks hasil ekstraksi. Tata letak asli PDF tidak dipertahankan.
                        {operationPreview.result.previewTextTruncated && " Teks dipotong untuk pratinjau."}
                      </p>
                      <pre className="document-preview-word">{operationPreview.result.previewText || "Tidak ada teks yang dapat ditampilkan."}</pre>
                    </div>
                  ) : (
                    <iframe
                      className="document-preview-pdf"
                      src={operationPreview.result.url}
                      title={`Pratinjau hasil ${operationPreview.result.name}`}
                    />
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

export default DocumentToolsPage;
