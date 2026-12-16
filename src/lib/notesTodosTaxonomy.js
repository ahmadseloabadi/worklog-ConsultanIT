function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function parseItemValues(raw) {
  let values;
  try {
    values = JSON.parse(raw || "{}");
  } catch {
    throw new Error("Data item Catatan/To Do di spreadsheet tidak valid.");
  }
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw new Error("Data item Catatan/To Do di spreadsheet tidak valid.");
  }
  return values;
}

export function normalizeTaxonomy(entries, defaults, fallbackName) {
  const source = Array.isArray(entries) && entries.length ? entries : defaults;
  const normalized = [];
  const seenNames = new Set();

  for (const entry of source) {
    const rawName = typeof entry === "string" ? entry : entry?.name;
    const name = String(rawName || "").trim();
    if (!name) continue;

    const key = name.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);

    normalized.push({
      name: fallbackName && key === fallbackName.toLowerCase() ? fallbackName : name,
      enabled: fallbackName && key === fallbackName.toLowerCase() ? true : entry?.enabled !== false,
    });
  }

  if (fallbackName && !seenNames.has(fallbackName.toLowerCase())) {
    normalized.push({ name: fallbackName, enabled: true });
  }
  if (normalized.length && !normalized.some((entry) => entry.enabled)) {
    normalized[0].enabled = true;
  }

  return normalized;
}

export function reconcileItemValues(values, type, activeNames) {
  if (!Array.isArray(activeNames) || !activeNames.length) {
    throw new Error("Minimal satu kategori atau status harus aktif.");
  }

  if (type === "notes") {
    return {
      ...values,
      __category: activeNames.includes(values.__category) ? values.__category : "Lainnya",
    };
  }

  if (type === "todos") {
    const status = activeNames.includes(values.__status) ? values.__status : activeNames[0];
    return {
      ...values,
      __status: status,
      __done: status === activeNames[activeNames.length - 1],
    };
  }

  throw new Error("Jenis data tidak valid.");
}

export function reconcileItemRows(rows, ownerEmail, type, activeNames) {
  const owner = normalizeEmail(ownerEmail);
  if (!owner) throw new Error("Akun Gmail tidak terdeteksi. Silakan masuk kembali.");

  return rows.flatMap((row, index) => {
    if (!row[0] || row[0] === "__FORM_SCHEMA__" || normalizeEmail(row[1]) !== owner) return [];

    const values = parseItemValues(row[5]);
    const nextValues = reconcileItemValues(values, type, activeNames);
    if (JSON.stringify(values) === JSON.stringify(nextValues)) return [];

    return [{ rowNumber: index + 2, values: nextValues }];
  });
}

export function buildTaxonomyBatchData(schemaRange, schemaValues, itemRangePrefix, itemUpdates) {
  return [
    { range: schemaRange, values: [schemaValues] },
    ...itemUpdates.map(({ rowNumber, values }) => ({
      range: `${itemRangePrefix}${rowNumber}`,
      values: [[JSON.stringify(values)]],
    })),
  ];
}

export function setTaxonomyEntryEnabled(taxonomy, index, enabled, type) {
  if (!["notes", "todos"].includes(type)) throw new Error("Jenis data tidak valid.");
  const entry = taxonomy[index];
  if (!entry) throw new Error("Kategori atau status tidak ditemukan.");

  const nextEnabled = Boolean(enabled);
  if (entry.enabled === nextEnabled) return taxonomy;
  if (type === "notes" && entry.name.toLowerCase() === "lainnya" && !nextEnabled) return taxonomy;
  if (type === "todos" && !nextEnabled && taxonomy.filter((choice) => choice.enabled).length <= 1) {
    return taxonomy;
  }

  return taxonomy.map((choice, choiceIndex) =>
    choiceIndex === index ? { ...choice, enabled: nextEnabled } : choice
  );
}
