const allowedStatuses = new Set(["PENDING", "ACTIVE", "SUSPENDED", "GRADUATED", "WITHDRAWN"]);
const structureTypes = new Set(["COLLEGE", "DEPARTMENT", "PROGRAMME", "COHORT", "ACADEMIC_YEAR", "SEMESTER", "COURSE"]);

const text = (value) => typeof value === "string" && value.trim().length > 0;
const fieldError = (field, code) => ({ field, code });

function validateRow(entityType, row) {
  const errors = [];
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    return [fieldError("_row", "ROW_MUST_BE_OBJECT")];
  }
  if (entityType === "STUDENT") {
    if (!text(row.student_number)) errors.push(fieldError("student_number", "REQUIRED_TEXT"));
    if (!text(row.full_name_ar)) errors.push(fieldError("full_name_ar", "REQUIRED_TEXT"));
    if (!text(row.full_name_en)) errors.push(fieldError("full_name_en", "REQUIRED_TEXT"));
    if (!text(row.cohort_code)) errors.push(fieldError("cohort_code", "REQUIRED_TEXT"));
    if (!Number.isInteger(row.current_academic_year) || row.current_academic_year < 1 || row.current_academic_year > 12) {
      errors.push(fieldError("current_academic_year", "INTEGER_OUT_OF_RANGE"));
    }
    if (row.academic_status !== undefined && !allowedStatuses.has(row.academic_status)) {
      errors.push(fieldError("academic_status", "UNSUPPORTED_STATUS"));
    }
  } else if (entityType === "ACADEMIC_STRUCTURE") {
    if (!structureTypes.has(row.record_type)) errors.push(fieldError("record_type", "UNSUPPORTED_RECORD_TYPE"));
    if (!text(row.code)) errors.push(fieldError("code", "REQUIRED_TEXT"));
    if (!text(row.name_ar)) errors.push(fieldError("name_ar", "REQUIRED_TEXT"));
    if (!text(row.name_en)) errors.push(fieldError("name_en", "REQUIRED_TEXT"));
    if (["DEPARTMENT", "PROGRAMME", "COHORT", "SEMESTER", "COURSE"].includes(row.record_type) && !text(row.parent_code)) {
      errors.push(fieldError("parent_code", "REQUIRED_PARENT_REFERENCE"));
    }
  } else if (entityType === "COURSE_REGISTRATION") {
    for (const field of ["student_number", "course_code", "cohort_code", "semester_code"]) {
      if (!text(row[field])) errors.push(fieldError(field, "REQUIRED_TEXT"));
    }
    if (row.status !== undefined && !["REGISTERED", "DROPPED", "COMPLETED", "INCOMPLETE"].includes(row.status)) {
      errors.push(fieldError("status", "UNSUPPORTED_STATUS"));
    }
  } else if (entityType === "QUESTION_BANK") {
    for (const field of ["course_code", "stem", "correct_option_key", "source_reference"]) {
      if (!text(row[field])) errors.push(fieldError(field, "REQUIRED_TEXT"));
    }
    if (!Array.isArray(row.options) || row.options.length < 4 || row.options.length > 5) {
      errors.push(fieldError("options", "OPTION_COUNT_MUST_BE_4_OR_5"));
    } else {
      const keys = row.options.map(option => option && String(option.key ?? ""));
      if (row.options.some(option => !option || !text(option.key) || !text(option.text)) ||
          new Set(keys).size !== keys.length || !keys.includes(row.correct_option_key)) {
        errors.push(fieldError("options", "OPTIONS_OR_ANSWER_KEY_INVALID"));
      }
    }
  } else {
    errors.push(fieldError("_batch", "UNSUPPORTED_ENTITY_TYPE"));
  }
  return errors;
}

function duplicateKey(entityType, row) {
  if (!row || typeof row !== "object") return null;
  if (entityType === "STUDENT") return text(row.student_number) ? row.student_number.trim() : null;
  if (entityType === "ACADEMIC_STRUCTURE") return text(row.record_type) && text(row.code) ? row.record_type + ":" + row.code.trim() : null;
  if (entityType === "COURSE_REGISTRATION") {
    return ["student_number", "course_code", "cohort_code", "semester_code"].every(key => text(row[key]))
      ? ["student_number", "course_code", "cohort_code", "semester_code"].map(key => row[key].trim()).join(":") : null;
  }
  return null;
}

/**
 * Validate normalized, already-mapped rows. Returns row numbers and safe field errors only;
 * it never returns source values, names, identifiers, or document content.
 */
export function validateImportRows({ entityType, rows }) {
  if (!Array.isArray(rows)) throw new TypeError("rows must be an array.");
  const seen = new Set();
  const validRowNumbers = [];
  const invalidRows = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const errors = validateRow(entityType, row);
    const key = duplicateKey(entityType, row);
    if (key && seen.has(key)) errors.push(fieldError("_row", "DUPLICATE_WITHIN_BATCH"));
    if (key) seen.add(key);
    if (errors.length) invalidRows.push({ rowNumber: index + 1, fieldErrors: errors });
    else validRowNumbers.push(index + 1);
  }
  return {
    entityType,
    totalRows: rows.length,
    validRows: validRowNumbers.length,
    invalidRows: invalidRows.length,
    validRowNumbers,
    invalidRowDetails: invalidRows
  };
}
