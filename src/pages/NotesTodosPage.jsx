import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import AppFooter from "@/components/AppFooter";
import AppHeader from "@/components/AppHeader";
import Icon from "@/components/Icon";
import { createCalendarEvent, updateCalendarEvent } from "@/lib/googleClient";
import {
  DEFAULT_FIELDS,
  DEFAULT_NOTE_CATEGORIES,
  DEFAULT_TODO_STATUSES,
  NOTES_TODOS_SPREADSHEET_ID,
  deleteNotesTodosItem,
  loadNotesTodos,
  saveNotesTodosFields,
  saveNotesTodosItem,
} from "@/lib/notesTodos";
import { requestCalendarAccess, signIn, useSession } from "@/lib/auth";
import { moveItemToCategory, persistOptimisticMove, reconcileItemsForBoard, scrollBoardWithKeyboard } from "@/lib/notesTodosBoard";
import { setTaxonomyEntryEnabled } from "@/lib/notesTodosTaxonomy";

const FIELD_TYPES = [
  { value: "text", label: "Teks singkat" },
  { value: "textarea", label: "Teks panjang" },
  { value: "date", label: "Tanggal" },
  { value: "select", label: "Pilihan" },
  { value: "checkbox", label: "Checkbox" },
];
const DEFAULT_CATEGORIES = DEFAULT_NOTE_CATEGORIES.map((name) => ({ name, enabled: true }));
const DEFAULT_STATUSES = DEFAULT_TODO_STATUSES.map((name) => ({ name, enabled: true }));

function createFieldId() {
  return crypto.randomUUID();
}

function calendarPayload(item, fields) {
  const date = item.dueDate;
  if (!date) throw new Error("Tambahkan field tanggal pada form dan isi tanggal jatuh tempo terlebih dahulu.");
  const summary = item.title || "To Do";
  const details = fields
    .filter((field) => field.type !== "checkbox" && item.values[field.id])
    .map((field) => `${field.label}: ${item.values[field.id]}`)
    .join("\n");
  const nextDay = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(nextDay.getTime()) || nextDay.toISOString().slice(0, 10) !== date) {
    throw new Error("Tanggal To Do tidak valid.");
  }
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  return {
    summary,
    description: details,
    start: { date },
    end: { date: nextDay.toISOString().slice(0, 10) },
  };
}

function formatNoteDate(value) {
  if (!value) return "Belum ada pembaruan";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Belum ada pembaruan";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function CustomizationModal({
  type,
  fields,
  categories,
  statuses,
  settingsTab,
  setSettingsTab,
  setCategories,
  setStatuses,
  updateField,
  moveField,
  setFields,
  handleSaveFields,
  saving,
  onClose,
}) {
  const choices = type === "notes" ? categories : statuses;
  const setChoices = type === "notes" ? setCategories : setStatuses;
  const label = type === "notes" ? "kategori" : "status";
  const maximumChoices = type === "notes" ? 21 : 20;
  const activeCount = choices.filter((choice) => choice.enabled).length;

  function updateChoice(index, patch) {
    setChoices((current) => current.map((choice, choiceIndex) =>
      choiceIndex === index ? { ...choice, ...patch } : choice
    ));
  }

  return (
    <div className="workspace-editor-backdrop workspace-settings-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="workspace-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-settings-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
            return;
          }
          if (event.key !== "Tab") return;
          const focusable = [...event.currentTarget.querySelectorAll(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
          )];
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && event.target === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && event.target === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <header className="workspace-settings-header">
          <div>
            <span className="summary-eyebrow">Pengaturan workspace</span>
            <h2 id="workspace-settings-title">Kustomisasi {type === "notes" ? "Catatan" : "To Do"}</h2>
            <p>Atur {label} dan struktur form secara terpisah.</p>
          </div>
          <button type="button" className="notes-icon-button" onClick={onClose} aria-label="Tutup kustomisasi" title="Tutup" autoFocus>
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="notes-settings-tabs" role="tablist" aria-label="Jenis kustomisasi">
          <button type="button" className={settingsTab === "taxonomy" ? "is-active" : ""} onClick={() => setSettingsTab("taxonomy")} role="tab" aria-selected={settingsTab === "taxonomy"}>
            <Icon name="notes" size={15} /> {type === "notes" ? "Kategori" : "Status papan"}
          </button>
          <button type="button" className={settingsTab === "fields" ? "is-active" : ""} onClick={() => setSettingsTab("fields")} role="tab" aria-selected={settingsTab === "fields"}>
            <Icon name="settings" size={15} /> Struktur form
          </button>
        </div>
        {settingsTab === "taxonomy" ? (
          <div className="workspace-taxonomy-panel">
            <div className="workspace-settings-section-heading">
              <div>
                <strong>Daftar {label}</strong>
                <span>{type === "notes" ? "Kelompokkan catatan agar lebih mudah ditemukan." : "Setiap status menjadi satu bilah pada papan."}</span>
              </div>
              <button
                type="button"
                className="submit-button"
                onClick={() => setChoices((current) => [
                  ...current,
                  { name: `${type === "notes" ? "Kategori" : "Status"} ${current.length + 1}`, enabled: true },
                ])}
                disabled={choices.length >= maximumChoices}
              >
                <Icon name="plus" size={15} /> Tambah {label}
              </button>
            </div>
            <div className="workspace-taxonomy-list">
              {choices.map((choice, index) => {
                const isFallback = type === "notes" && choice.name.toLowerCase() === "lainnya";
                const cannotDeactivate = isFallback || (type === "todos" && choice.enabled && activeCount <= 1);
                const cannotDelete = isFallback || (type === "todos" && choice.enabled && activeCount <= 1);
                return (
                  <div className="workspace-taxonomy-row" key={`${choice.name}-${index}`}>
                    <span className="workspace-taxonomy-order">{index + 1}</span>
                    <input
                      className="field-control"
                      value={choice.name}
                      onChange={(event) => updateChoice(index, { name: event.target.value })}
                      aria-label={isFallback ? "Kategori cadangan Lainnya" : `${label} ${index + 1}`}
                      maxLength={60}
                      readOnly={isFallback}
                      title={isFallback ? "Kategori cadangan tidak dapat diubah" : undefined}
                    />
                    <label className="workspace-taxonomy-active">
                      <input
                        type="checkbox"
                        checked={choice.enabled}
                        disabled={cannotDeactivate}
                        onChange={(event) => setChoices((current) =>
                          setTaxonomyEntryEnabled(current, index, event.target.checked, type)
                        )}
                        aria-label={`Aktifkan ${label} ${choice.name}`}
                      />
                      <span>Aktif</span>
                    </label>
                    <button
                      type="button"
                      className="notes-icon-button is-danger"
                      onClick={() => setChoices((current) => current.filter((_, choiceIndex) => choiceIndex !== index))}
                      disabled={cannotDelete}
                      aria-label={`Hapus ${label} ${choice.name}`}
                      title={`Hapus ${label}`}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="workspace-settings-note">
              {type === "notes"
                ? "Kategori Lainnya selalu aktif dan tidak dapat diubah atau dihapus. Catatan dari kategori yang dihapus atau dinonaktifkan dipindahkan ke sini."
                : "Tugas dari status yang dihapus atau dinonaktifkan akan dipindahkan ke status aktif pertama saat disimpan."}
            </p>
            <button type="button" className="submit-button workspace-settings-save" onClick={handleSaveFields} disabled={saving}>
              {saving ? "Menyimpan..." : `Simpan ${label}`}
            </button>
          </div>
        ) : (
          <div className="workspace-fields-panel">
            <div className="workspace-settings-section-heading">
              <div>
                <strong>Struktur form</strong>
                <span>Atur nama, tipe, urutan, dan field wajib.</span>
              </div>
              <button type="button" className="clear-form-button" onClick={() => setFields((current) => current.length >= 20 ? current : [...current, { id: createFieldId(), label: "Field baru", type: "text", required: false }])} disabled={fields.length >= 20}>
                <Icon name="plus" size={15} /> Tambah field
              </button>
            </div>
            <div className="workspace-fields-list">
              {fields.map((field, index) => (
                <div className="notes-field-config" key={field.id}>
                  <label><span>Nama field</span><input className="field-control" value={field.label} onChange={(event) => updateField(field.id, { label: event.target.value })} maxLength={60} /></label>
                  <label><span>Tipe</span><select className="field-control" value={field.type} onChange={(event) => updateField(field.id, { type: event.target.value, options: event.target.value === "select" ? field.options || ["Pilihan 1"] : field.options })}>{FIELD_TYPES.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
                  {field.type === "select" && <label className="notes-field-options"><span>Pilihan (pisahkan dengan koma)</span><input className="field-control" value={(field.options || []).join(", ")} onChange={(event) => updateField(field.id, { options: event.target.value.split(",").map((option) => option.trim()) })} /></label>}
                  <label className="notes-required"><input type="checkbox" checked={field.required} onChange={(event) => updateField(field.id, { required: event.target.checked })} /> Wajib</label>
                  <div className="notes-field-actions"><button type="button" className="text-button" onClick={() => moveField(index, -1)} disabled={index === 0} aria-label="Pindah ke atas">↑</button><button type="button" className="text-button" onClick={() => moveField(index, 1)} disabled={index === fields.length - 1} aria-label="Pindah ke bawah">↓</button><button type="button" className="text-button" onClick={() => setFields((current) => current.filter((entry) => entry.id !== field.id))}>Hapus</button></div>
                </div>
              ))}
            </div>
            <button type="button" className="submit-button workspace-settings-save" onClick={handleSaveFields} disabled={saving}>{saving ? "Menyimpan..." : "Simpan struktur form"}</button>
          </div>
        )}
      </section>
    </div>
  );
}

export default function NotesTodosPage() {
  const { data: session, status } = useSession();
  const { pathname } = useLocation();
  const type = pathname === "/todos" ? "todos" : "notes";
  const [fields, setFields] = useState(DEFAULT_FIELDS.notes);
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [statuses, setStatuses] = useState(DEFAULT_STATUSES);
  const [items, setItems] = useState([]);
  const [values, setValues] = useState({});
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyItem, setBusyItem] = useState("");
  const [draggedItemId, setDraggedItemId] = useState("");
  const [dragOverStatus, setDragOverStatus] = useState("");
  const [dragOverCategory, setDragOverCategory] = useState("");
  const [message, setMessage] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [settingsPanel, setSettingsPanel] = useState("");
  const [settingsTab, setSettingsTab] = useState("fields");
  const editorRef = useRef(null);

  const titleField = useMemo(
    () => fields.find((field) => field.type !== "checkbox"),
    [fields]
  );
  const activeCategories = categories.filter((category) => category.enabled);
  const activeStatuses = statuses.filter((statusName) => statusName.enabled);
  const noteSummary = useMemo(() => {
    const latest = [...items]
      .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0))[0];
    return {
      total: items.length,
      withDetails: items.filter((item) => Object.values(item.values || {}).some((value) => value !== "" && value !== false && value !== undefined)).length,
      latestTitle: latest?.title || "Belum ada catatan",
      latestDate: formatNoteDate(latest?.updatedAt || latest?.createdAt),
    };
  }, [items]);

  useEffect(() => {
    let cancelled = false;
    const email = session?.user?.email;
    setItems([]);
    setFields(DEFAULT_FIELDS[type]);
    setCategories(DEFAULT_CATEGORIES);
    setStatuses(DEFAULT_STATUSES);
    setValues({});
    setEditing(null);
    setMessage(null);
    setEditorOpen(false);
    setSettingsPanel("");
    if (!email) return undefined;

    async function load() {
      setLoading(true);
      try {
        const result = await loadNotesTodos(email, type, NOTES_TODOS_SPREADSHEET_ID);
        if (cancelled) return;
        setFields(result.fields);
        setCategories(result.categories || DEFAULT_CATEGORIES);
        setStatuses(result.statuses || DEFAULT_STATUSES);
        setItems(result.items);
      } catch (error) {
        if (!cancelled) setMessage({ type: "error", text: error.message || "Data tidak dapat dimuat." });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => { cancelled = true; };
  }, [session?.user?.email, type]);

  function updateField(fieldId, patch) {
    setFields((current) => current.map((field) => field.id === fieldId ? { ...field, ...patch } : field));
  }

  function moveField(index, direction) {
    setFields((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function handleSaveFields() {
    if (!session?.user?.email) return;
    setSaving(true);
    setMessage(null);
    try {
      const saved = await saveNotesTodosFields(session.user.email, type, NOTES_TODOS_SPREADSHEET_ID, fields, { categories, statuses });
      setFields(saved);
      setItems((current) => reconcileItemsForBoard(current, type, type === "notes" ? categories : statuses));
      setMessage({ type: "success", text: `Pengaturan ${type === "notes" ? "Catatan" : "To Do"} berhasil disimpan.` });
    } catch (error) {
      setMessage({ type: "error", text: error.message || "Form tidak dapat disimpan." });
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!session?.user?.email) return;
    if (!fields.length) {
      setMessage({ type: "error", text: "Tambahkan minimal satu field sebelum menyimpan." });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const savedFields = await saveNotesTodosFields(session.user.email, type, NOTES_TODOS_SPREADSHEET_ID, fields, { categories, statuses });
      setFields(savedFields);
      setItems((current) => reconcileItemsForBoard(current, type, type === "notes" ? categories : statuses));
      const item = await saveNotesTodosItem(
        session.user.email,
        type,
        NOTES_TODOS_SPREADSHEET_ID,
        savedFields,
        values,
        editing,
        { categories, statuses }
      );
      setItems((current) => editing
        ? current.map((existing) => existing.id === item.id ? item : existing)
        : [item, ...current]);
      setValues({});
      setEditing(null);
      setEditorOpen(false);
      setMessage({ type: "success", text: `${type === "notes" ? "Catatan" : "To Do"} berhasil disimpan.` });
    } catch (error) {
      setMessage({ type: "error", text: error.message || "Data tidak dapat disimpan." });
    } finally {
      setSaving(false);
    }
  }

  function startEditing(item) {
    setEditing(item);
    setSettingsPanel("");
    setValues({
      ...Object.fromEntries(fields.map((field) => [field.id, item.values[field.id] ?? (field.type === "checkbox" ? false : "")])),
      __category: item.category || activeCategories[0]?.name || "Lainnya",
    });
    setMessage(null);
    setEditorOpen(true);
  }

  function startNewItem() {
    setEditing(null);
    setSettingsPanel("");
    setValues(type === "notes" ? { __category: activeCategories[0]?.name || "Lainnya" } : {});
    setMessage(null);
    setEditorOpen(true);
    window.requestAnimationFrame(() => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
      const firstControl = editor.querySelector("form input, form textarea, form select");
      (firstControl || editor).focus({ preventScroll: true });
    });
  }

  function openCustomizer() {
    setSettingsTab("fields");
    setSettingsPanel("fields");
  }

  async function handleMoveCategory(item, nextCategory) {
    if (!session?.user?.email || !activeCategories.some((category) => category.name === nextCategory) || item.category === nextCategory) return;
    const previousCategory = item.category;
    setItems((current) => moveItemToCategory(current, item.id, nextCategory).items);
    setBusyItem(item.id);
    try {
      await saveNotesTodosItem(session.user.email, type, NOTES_TODOS_SPREADSHEET_ID, fields, { ...item.values, __category: nextCategory }, { ...item, category: nextCategory }, { categories, statuses });
    } catch (error) {
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, category: previousCategory, values: { ...entry.values, __category: previousCategory } } : entry));
      setMessage({ type: "error", text: error.message || "Kategori catatan tidak dapat diperbarui." });
    } finally {
      setBusyItem("");
    }
  }

  async function handleDelete(item) {
    if (!session?.user?.email) return;
    setBusyItem(item.id);
    setMessage(null);
    try {
      await deleteNotesTodosItem(session.user.email, type, NOTES_TODOS_SPREADSHEET_ID, item.id);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      if (editing?.id === item.id) {
        setEditing(null);
        setValues({});
      }
      setMessage({ type: "success", text: "Item berhasil dihapus." });
    } catch (error) {
      setMessage({ type: "error", text: error.message || "Item tidak dapat dihapus." });
    } finally {
      setBusyItem("");
    }
  }

  async function handleMoveStatus(item, nextStatus) {
    if (!session?.user?.email) return;
    const activeStatusNames = activeStatuses.map((statusName) => statusName.name);
    if (!activeStatusNames.includes(nextStatus) || item.status === nextStatus) return;
    setBusyItem(item.id);
    setMessage(null);
    const nextValues = { ...item.values, __status: nextStatus, __done: nextStatus === activeStatusNames[activeStatusNames.length - 1] };
    const result = await persistOptimisticMove(
      items,
      item.id,
      nextStatus,
      (movedItem) => saveNotesTodosItem(
        session.user.email,
        type,
        NOTES_TODOS_SPREADSHEET_ID,
        fields,
        nextValues,
        { ...movedItem, done: nextStatus === activeStatusNames[activeStatusNames.length - 1] },
        { categories, statuses }
      ),
      setItems,
      (itemId, previousItem) => setItems((current) => current.map((entry) => entry.id === itemId ? previousItem : entry))
    );
    if (result.moved && !result.persisted) {
      setMessage({ type: "error", text: result.error?.message || "Status To Do tidak dapat diperbarui." });
    } else if (result.persisted) {
      const savedItem = result.items.find((entry) => entry.id === item.id);
      setItems((current) => current.map((entry) => entry.id === item.id ? savedItem : entry));
    }
    setBusyItem("");
  }

  async function handleDropStatus(itemId, statusName) {
    const item = items.find((entry) => entry.id === itemId);
    setDraggedItemId("");
    setDragOverStatus("");
    if (item) await handleMoveStatus(item, statusName);
  }

  async function handleCalendar(item) {
    if (!session?.user?.email) return;
    setBusyItem(item.id);
    setMessage(null);
    try {
      await requestCalendarAccess();
      const eventPayload = calendarPayload(item, fields);
      const event = item.calendarEvent?.id
        ? await updateCalendarEvent(item.calendarEvent.id, eventPayload)
        : await createCalendarEvent(eventPayload);
      const updated = await saveNotesTodosItem(
        session.user.email,
        type,
        NOTES_TODOS_SPREADSHEET_ID,
        fields,
        item.values,
        { ...item, calendarEvent: { id: event.id, htmlLink: event.htmlLink } },
        { categories, statuses }
      );
      setItems((current) => current.map((entry) => entry.id === item.id ? updated : entry));
      setMessage({ type: "success", text: "To Do berhasil disinkronkan ke Google Calendar." });
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message || "Google Calendar tidak dapat diakses. Pastikan Calendar API aktif di Google Cloud.",
      });
    } finally {
      setBusyItem("");
    }
  }

  return (
    <main className="app-shell">
      <AppHeader />
      <div className="page-content">
        <section className="page-intro notes-intro">
          <div>
            <p className="page-eyebrow"><span />Workspace pribadi</p>
            <h1>{type === "notes" ? <>Catatan <em>pribadi.</em></> : <>Papan <em>To Do.</em></>}</h1>
            <p className="page-subtitle">{type === "notes" ? "Simpan ide dan sesuaikan form sesuai cara kerja Anda." : "Atur pekerjaan dalam papan yang bisa dipindahkan antarstatus."}</p>
          </div>
          {session?.user?.email && <span className="notes-account">{session.user.email}</span>}
        </section>
        {type === "notes" && session && (
          <section className="notes-insight-panel" aria-label="Ringkasan catatan">
            <div className="notes-insight-stats">
              <div className="notes-insight-stat">
                <span className="notes-insight-label">Total catatan</span>
                <strong>{noteSummary.total}</strong>
                <span>tersimpan di workspace</span>
              </div>
              <div className="notes-insight-stat">
                <span className="notes-insight-label">Catatan berisi detail</span>
                <strong>{noteSummary.withDetails}</strong>
                <span>dengan informasi tambahan</span>
              </div>
              <div className="notes-insight-stat">
                <span className="notes-insight-label">Pembaruan terbaru</span>
                <strong>{noteSummary.latestDate}</strong>
                <span>{noteSummary.latestTitle}</span>
              </div>
            </div>
            <div className="notes-insight-guide">
              <span className="notes-insight-guide-icon"><Icon name="info" size={18} /></span>
              <div>
                <strong>Gunakan Catatan sebagai pusat ide</strong>
                <p>Simpan keputusan, link, atau poin penting. Tambahkan field melalui Kustomisasi jika Anda membutuhkan struktur yang lebih spesifik.</p>
              </div>
            </div>
          </section>
        )}
        {message && (
          <div className={`notes-message is-${message.type}`} role={message.type === "error" ? "alert" : "status"}>
            {message.text}
            <button type="button" onClick={() => setMessage(null)} aria-label="Tutup pesan">
              <Icon name="close" size={15} />
            </button>
          </div>
        )}

        {status === "loading" ? (
          <div className="state-panel" role="status">Memuat status akun...</div>
        ) : !session ? (
          <section className="auth-panel">
            <div className="auth-mark" aria-hidden="true">WL</div>
            <div>
              <p className="auth-eyebrow">Akses workspace</p>
              <h2>Masuk untuk membuka {type === "notes" ? "Catatan" : "To Do"}</h2>
              <p>Data akan tersimpan di spreadsheet yang terhubung ke akun Google Anda.</p>
            </div>
            <button className="session-button sign-in-button" onClick={() => signIn("google")}>
              Masuk dengan Google
            </button>
          </section>
        ) : (
          <>
            <div className={`notes-workspace${type === "todos" ? " is-todos" : ""}`}>
              {editorOpen && (
                <div
                  className="workspace-editor-backdrop"
                  onMouseDown={(event) => {
                    if (event.target === event.currentTarget) {
                      setEditorOpen(false);
                      setSettingsPanel("");
                    }
                  }}
                >
              <section
                className="notes-editor-card workspace-editor-modal"
                ref={editorRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-labelledby="workspace-editor-title"
              >
                <div className="notes-card-heading">
                  <div>
                    <span className="summary-eyebrow">{editing ? "Ubah item" : "Buat baru"}</span>
                    <h2 id="workspace-editor-title">{type === "notes" ? "Catatan baru" : "Tugas baru"}</h2>
                  </div>
                  <button type="button" className="notes-icon-button" onClick={() => { setEditorOpen(false); setSettingsPanel(""); }} aria-label={`Tutup popup ${type === "notes" ? "catatan" : "tugas"}`} title="Tutup">
                    <Icon name="close" size={18} />
                  </button>
                  <button type="button" className="clear-form-button editor-customize-button" onClick={() => { setEditorOpen(false); setSettingsTab("fields"); setSettingsPanel("fields"); }}>
                    <Icon name="settings" size={15} /> Kustomisasi
                  </button>
                  <details
                    className="notes-customizer"
                    hidden
                    open={Boolean(settingsPanel)}
                    onToggle={(event) => {
                      if (!event.currentTarget.open) setSettingsPanel("");
                    }}
                  >
                    <summary><Icon name="settings" size={16} /> Kustomisasi form</summary>
                    <div className="notes-customizer-content">
                      <p>Atur kategori/status dan struktur form secara terpisah agar lebih mudah dipahami.</p>
                      <div className="notes-settings-tabs" role="tablist" aria-label="Jenis kustomisasi">
                        <button type="button" className={settingsTab === "taxonomy" ? "is-active" : ""} onClick={() => setSettingsTab("taxonomy")} role="tab" aria-selected={settingsTab === "taxonomy"}>
                          <Icon name="notes" size={15} /> {type === "notes" ? "Kategori" : "Status papan"}
                        </button>
                        <button type="button" className={settingsTab === "fields" ? "is-active" : ""} onClick={() => setSettingsTab("fields")} role="tab" aria-selected={settingsTab === "fields"}>
                          <Icon name="settings" size={15} /> Struktur form
                        </button>
                      </div>
                      {settingsTab === "taxonomy" && <div className="notes-taxonomy-config">
                        {type === "notes" ? (
                          <label>
                            <span>Kategori catatan</span>
                            <input
                              className="field-control"
                              value={categories.map((category) => category.name).join(", ")}
                              onChange={(event) => setCategories(event.target.value.split(",").map((value) => ({ name: value.trim(), enabled: true })).filter((category) => category.name))}
                              placeholder="Penting, Pribadi, Lainnya"
                            />
                            <small>Pisahkan kategori dengan koma. Kategori pertama menjadi default.</small>
                          </label>
                        ) : (
                          <label>
                            <span>Status papan To Do</span>
                            <input
                              className="field-control"
                              value={statuses.map((statusName) => statusName.name).join(", ")}
                              onChange={(event) => setStatuses(event.target.value.split(",").map((value) => ({ name: value.trim(), enabled: true })).filter((statusName) => statusName.name))}
                              placeholder="Belum dimulai, Sedang dikerjakan, Selesai"
                            />
                            <small>Pisahkan status dengan koma. Status terakhir dianggap selesai.</small>
                          </label>
                        )}
                        <div className="notes-customizer-actions">
                          <button type="button" className="submit-button" onClick={handleSaveFields} disabled={saving}>
                            {saving ? "Menyimpan..." : `Simpan ${type === "notes" ? "kategori" : "status"}`}
                          </button>
                        </div>
                      </div>}
                      {settingsTab === "fields" && <>
                      <div className="notes-settings-heading">
                        <strong>Struktur form</strong>
                        <span>Atur nama, tipe, urutan, dan field wajib.</span>
                      </div>
                      {fields.map((field, index) => (
                        <div className="notes-field-config" key={field.id}>
                          <label>
                            <span>Nama field</span>
                            <input
                              className="field-control"
                              value={field.label}
                              onChange={(event) => updateField(field.id, { label: event.target.value })}
                              maxLength={60}
                            />
                          </label>
                          <label>
                            <span>Tipe</span>
                            <select
                              className="field-control"
                              value={field.type}
                              onChange={(event) => updateField(field.id, {
                                type: event.target.value,
                                options: event.target.value === "select" ? field.options || ["Pilihan 1"] : field.options,
                              })}
                            >
                              {FIELD_TYPES.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                            </select>
                          </label>
                          {field.type === "select" && (
                            <label className="notes-field-options">
                              <span>Pilihan (pisahkan dengan koma)</span>
                              <input
                                className="field-control"
                                value={(field.options || []).join(", ")}
                                onChange={(event) => updateField(field.id, {
                                  options: event.target.value.split(",").map((option) => option.trim()),
                                })}
                              />
                            </label>
                          )}
                          <label className="notes-required">
                            <input
                              type="checkbox"
                              checked={field.required}
                              onChange={(event) => updateField(field.id, { required: event.target.checked })}
                            />
                            Wajib
                          </label>
                          <div className="notes-field-actions">
                            <button type="button" className="text-button" onClick={() => moveField(index, -1)} disabled={index === 0} aria-label="Pindah ke atas">↑</button>
                            <button type="button" className="text-button" onClick={() => moveField(index, 1)} disabled={index === fields.length - 1} aria-label="Pindah ke bawah">↓</button>
                            <button type="button" className="text-button" onClick={() => setFields((current) => current.filter((entry) => entry.id !== field.id))}>Hapus</button>
                          </div>
                        </div>
                      ))}
                      <div className="notes-customizer-actions">
                        <button
                          type="button"
                          className="clear-form-button"
                          onClick={() => setFields((current) => current.length >= 20
                            ? current
                            : [...current, { id: createFieldId(), label: "Field baru", type: "text", required: false }])}
                          disabled={fields.length >= 20}
                        >
                          <Icon name="plus" size={15} /> Tambah field
                        </button>
                        <button type="button" className="submit-button" onClick={handleSaveFields} disabled={saving}>
                          {saving ? "Menyimpan..." : "Simpan form"}
                        </button>
                      </div>
                      </>}
                    </div>
                  </details>
                </div>

                <form onSubmit={handleSubmit}>
                  {type === "notes" && (
                    <label className="field">
                      <span className="field-label">Kategori</span>
                      <select
                        className="field-control"
                        value={values.__category || activeCategories[0]?.name || "Lainnya"}
                        onChange={(event) => setValues((current) => ({ ...current, __category: event.target.value }))}
                      >
                        {activeCategories.map((category) => <option key={category.name} value={category.name}>{category.name}</option>)}
                      </select>
                    </label>
                  )}
                  {fields.map((field) => (
                    <label className="field" key={field.id}>
                      <span className="field-label">
                        {field.label}{field.required && <span className="required-mark"> *</span>}
                      </span>
                      {field.type === "textarea" ? (
                        <textarea
                          className="field-control field-textarea"
                          value={values[field.id] || ""}
                          onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))}
                          required={field.required}
                        />
                      ) : field.type === "select" ? (
                        <select
                          className="field-control"
                          value={values[field.id] || ""}
                          onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))}
                          required={field.required}
                        >
                          <option value="">Pilih...</option>
                          {(field.options || []).map((option) => <option key={option} value={option}>{option}</option>)}
                        </select>
                      ) : field.type === "checkbox" ? (
                        <span className="notes-checkbox-control">
                          <input
                            type="checkbox"
                            checked={Boolean(values[field.id])}
                            onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.checked }))}
                            required={field.required}
                          />
                          <span>{field.label}</span>
                        </span>
                      ) : (
                        <input
                          className="field-control"
                          type={field.type === "date" ? "date" : "text"}
                          value={values[field.id] || ""}
                          onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))}
                          required={field.required}
                        />
                      )}
                    </label>
                  ))}
                  {!fields.length && <p className="notes-empty-fields">Tambahkan setidaknya satu field melalui Kustomisasi form.</p>}
                  <div className="notes-form-actions">
                    {editing && (
                      <button type="button" className="clear-form-button" onClick={() => { setEditing(null); setValues({}); setEditorOpen(false); }}>
                        Batal
                      </button>
                    )}
                    <button className="submit-button" type="submit" disabled={saving || !fields.length} aria-busy={saving}>
                      {saving ? "Menyimpan..." : editing ? "Simpan perubahan" : type === "notes" ? "Simpan catatan" : "Simpan To Do"}
                    </button>
                  </div>
                </form>
              </section>
                </div>
              )}

              {settingsPanel && (
                <CustomizationModal
                  type={type}
                  fields={fields}
                  categories={categories}
                  statuses={statuses}
                  settingsTab={settingsTab}
                  setSettingsTab={setSettingsTab}
                  setCategories={setCategories}
                  setStatuses={setStatuses}
                  updateField={updateField}
                  moveField={moveField}
                  setFields={setFields}
                  handleSaveFields={handleSaveFields}
                  saving={saving}
                  onClose={() => setSettingsPanel("")}
                />
              )}

              <section className={`notes-list-section${type === "todos" ? " is-kanban" : ""}`}>
                <div className="notes-list-heading">
                  <div>
                    <span className="summary-eyebrow">Tersimpan di spreadsheet</span>
                    <h2>{type === "notes" ? "Catatan Anda" : "Papan tugas"}</h2>
                  </div>
                  {type === "notes" ? (
                    <div className="notes-list-toolbar">
                      <span className="notes-count" aria-label={`${items.length} catatan`}>{items.length}</span>
                      <button type="button" className="submit-button notes-add-button" onClick={startNewItem}>
                        <Icon name="plus" size={15} /> Tambah catatan
                      </button>
                      <button type="button" className="clear-form-button" onClick={openCustomizer}>
                        <Icon name="settings" size={15} /> Kustomisasi
                      </button>
                    </div>
                  ) : (
                    <div className="todo-board-toolbar">
                      <span className="notes-count" aria-label={`${items.length} tugas`}>{items.length}</span>
                      <button type="button" className="submit-button" onClick={startNewItem}>
                        <Icon name="plus" size={15} /> Tambah tugas
                      </button>
                      <button
                        type="button"
                        className="clear-form-button"
                        onClick={openCustomizer}
                      >
                        <Icon name="settings" size={15} /> Kustomisasi
                      </button>
                    </div>
                  )}
                </div>
                {loading ? (
                  <div className="state-panel" role="status">Memuat data...</div>
                ) : type === "notes" && !items.length ? (
                  <div className="notes-empty">
                    <Icon name="documents" size={24} />
                    <p>Belum ada catatan. Gunakan tombol Tambah catatan untuk mulai.</p>
                  </div>
                ) : type === "notes" ? (
                  <div
                    className="notes-board"
                    role="region"
                    aria-label="Papan Catatan. Gunakan tombol panah kiri atau kanan untuk menggulir kategori."
                    tabIndex={0}
                    onKeyDown={scrollBoardWithKeyboard}
                  >
                    {activeCategories.map(({ name: category }, index) => {
                      const categoryItems = items.filter((item) => item.category === category);
                      return (
                        <section className={`notes-column${dragOverCategory === category ? " is-drop-target" : ""}`} key={category} aria-labelledby={`notes-column-${index}`} onDragOver={(event) => { event.preventDefault(); setDragOverCategory(category); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragOverCategory(""); }} onDrop={(event) => { event.preventDefault(); setDragOverCategory(""); const item = items.find((entry) => entry.id === (event.dataTransfer.getData("text/plain") || draggedItemId)); if (item) void handleMoveCategory(item, category); }}>
                          <header className="notes-column-heading">
                            <div><span className="todo-column-kicker">Kategori</span><h3 id={`notes-column-${index}`}>{category}</h3></div>
                            <span aria-label={`${categoryItems.length} catatan`}>{categoryItems.length}</span>
                          </header>
                          <div className="notes-column-cards">
                            {categoryItems.map((item) => (
                              <article className={`notes-item${draggedItemId === item.id ? " is-dragging" : ""}`} key={item.id} draggable={busyItem !== item.id} onDragStart={(event) => { setDraggedItemId(item.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.id); }} onDragEnd={() => { setDraggedItemId(""); setDragOverCategory(""); }}>
                                <div className="notes-item-content">
                                  <label className="notes-category-control">
                                    <span>Kategori</span>
                                    <select
                                      className="notes-item-category"
                                      value={item.category}
                                      disabled={busyItem === item.id}
                                      aria-busy={busyItem === item.id}
                                      onChange={(event) => void handleMoveCategory(item, event.target.value)}
                                    >
                                      {activeCategories.map((option) => <option key={option.name} value={option.name}>{option.name}</option>)}
                                    </select>
                                  </label>
                                  <h3>{item.title || "Tanpa judul"}</h3>
                                  {fields.filter((field) => field.id !== titleField?.id && item.values[field.id] !== undefined && item.values[field.id] !== "").map((field) => <p className="notes-item-detail" key={field.id}><strong>{field.label}:</strong> {field.type === "checkbox" ? (item.values[field.id] ? "Ya" : "Tidak") : item.values[field.id]}</p>)}
                                  {item.dueDate && <span className="notes-item-date">Jatuh tempo {item.dueDate}</span>}
                                </div>
                                <div className="notes-item-actions">
                                  <button type="button" className="notes-icon-button" onClick={() => startEditing(item)} aria-label={`Edit ${item.title || "catatan"}`} title="Edit"><Icon name="edit" size={16} /><span className="notes-action-label">Edit</span></button>
                                  <button type="button" className="notes-icon-button is-danger" onClick={() => handleDelete(item)} disabled={busyItem === item.id} aria-label={`Hapus ${item.title || "catatan"}`} title="Hapus"><Icon name="trash" size={16} /><span className="notes-action-label">Hapus</span></button>
                                </div>
                              </article>
                            ))}
                            {!categoryItems.length && <p className="todo-column-empty">Geser catatan ke sini atau buat catatan baru.</p>}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    className="todo-board"
                    role="region"
                    aria-label="Papan To Do. Gunakan tombol panah kiri atau kanan untuk menggulir status."
                    tabIndex={0}
                    onKeyDown={scrollBoardWithKeyboard}
                  >
                    {activeStatuses.map(({ name: statusName }, index) => {
                      const statusItems = items.filter((item) => item.status === statusName);
                      return (
                        <section
                          className={`todo-column${dragOverStatus === statusName ? " is-drop-target" : ""}`}
                          key={statusName}
                          aria-labelledby={`todo-column-${index}`}
                          onDragEnter={(event) => {
                            event.preventDefault();
                            setDragOverStatus(statusName);
                          }}
                          onDragOver={(event) => {
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "move";
                            if (dragOverStatus !== statusName) setDragOverStatus(statusName);
                          }}
                          onDragLeave={(event) => {
                            if (!event.currentTarget.contains(event.relatedTarget)) setDragOverStatus("");
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            void handleDropStatus(event.dataTransfer.getData("text/plain") || draggedItemId, statusName);
                          }}
                        >
                          <header className="todo-column-heading">
                            <div>
                              <span className="todo-column-kicker">Tahap</span>
                              <h3 id={`todo-column-${index}`}>{statusName}</h3>
                            </div>
                            <span aria-label={`${statusItems.length} tugas`}>{statusItems.length}</span>
                          </header>
                          <div className="todo-column-cards">
                            {statusItems.map((item) => (
                              <article
                                className={`todo-card${item.status === activeStatuses[activeStatuses.length - 1]?.name ? " is-done" : ""}${draggedItemId === item.id ? " is-dragging" : ""}`}
                                key={item.id}
                                draggable={busyItem !== item.id}
                                aria-label={`Tugas ${item.title || "Tanpa judul"}`}
                                onDragStart={(event) => {
                                  setDraggedItemId(item.id);
                                  setDragOverStatus(item.status);
                                  event.dataTransfer.effectAllowed = "move";
                                  event.dataTransfer.setData("text/plain", item.id);
                                }}
                                onDragEnd={() => { setDraggedItemId(""); setDragOverStatus(""); }}
                              >
                                <div className="todo-card-topline">
                                  <span className={`todo-priority-dot is-${String(item.values["todo-priority"] || "normal").toLowerCase()}`} />
                                  <select
                                    className="todo-card-status"
                                    aria-label={`Status ${item.title}`}
                                    value={item.status}
                                    disabled={busyItem === item.id}
                                    aria-busy={busyItem === item.id}
                                    onChange={(event) => void handleMoveStatus(item, event.target.value)}
                                  >
                                    {activeStatuses.map((option) => <option key={option.name} value={option.name}>{option.name}</option>)}
                                  </select>
                                </div>
                                <h4>{item.title || "Tanpa judul"}</h4>
                                {fields.filter((field) => field.id !== titleField?.id && item.values[field.id] !== undefined && item.values[field.id] !== "").map((field) => (
                                  <p className="notes-item-detail" key={field.id}>
                                    {field.type === "checkbox"
                                      ? <><strong>{field.label}:</strong> {item.values[field.id] ? "Ya" : "Tidak"}</>
                                      : item.values[field.id]}
                                  </p>
                                ))}
                                {item.dueDate && <span className="notes-item-date">Jatuh tempo {item.dueDate}</span>}
                                {item.calendarEvent?.htmlLink && (
                                  <a className="notes-calendar-link" href={item.calendarEvent.htmlLink} target="_blank" rel="noreferrer">
                                    Buka di Google Calendar
                                  </a>
                                )}
                                <footer className="todo-card-footer">
                                  <span className="todo-drag-hint" aria-hidden="true">⠿ Geser kartu</span>
                                  <div className="notes-item-actions">
                                    {item.dueDate && (
                                      <button type="button" className="notes-icon-button" onClick={() => handleCalendar(item)} disabled={busyItem === item.id} title={item.calendarEvent ? "Perbarui acara Google Calendar" : "Tambahkan ke Google Calendar"} aria-label={item.calendarEvent ? "Perbarui acara Google Calendar" : "Tambahkan ke Google Calendar"}>
                                        <Icon name="calendar" size={16} />
                                      </button>
                                    )}
                                    <button type="button" className="notes-icon-button" onClick={() => startEditing(item)} aria-label={`Edit ${item.title}`} title="Edit">
                                      <Icon name="edit" size={15} />
                                    </button>
                                    <button type="button" className="notes-icon-button is-danger" onClick={() => handleDelete(item)} disabled={busyItem === item.id} aria-label={`Hapus ${item.title}`} title="Hapus">
                                      <Icon name="trash" size={15} />
                                    </button>
                                  </div>
                                </footer>
                              </article>
                            ))}
                            {!statusItems.length && <p className="todo-column-empty">Lepas kartu di sini atau buat tugas baru.</p>}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </div>
      <AppFooter />
    </main>
  );
}
