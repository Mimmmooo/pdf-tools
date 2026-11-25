interface FormFieldMethods {
  getName(): string;
  setText?: (value: string | undefined) => void;
  getText?: () => string | undefined;
  check?: () => void;
  uncheck?: () => void;
  isChecked?: () => boolean;
  select?: (value: string | string[]) => void;
  getSelected?: () => string[];
  getOptions?: () => string[];
}

export interface PdfFormFieldInfo {
  name: string;
  type: "text" | "checkbox" | "choice" | "unsupported";
  options: string[];
  value: string;
}

function getFieldMethods(field: unknown): FormFieldMethods {
  return field as FormFieldMethods;
}

function getFieldType(
  field: FormFieldMethods,
): PdfFormFieldInfo["type"] {
  if (field.setText) return "text";
  if (field.check && field.uncheck) return "checkbox";
  if (field.select) return "choice";
  return "unsupported";
}

export async function listPdfFormFields(
  bytes: Uint8Array,
): Promise<PdfFormFieldInfo[]> {
  const { PDFDocument } = await import("pdf-lib");
  const document = await PDFDocument.load(bytes);
  const form = document.getForm();

  return form.getFields().map((field) => {
    const methods = getFieldMethods(field);
    const type = getFieldType(methods);
    const value =
      type === "text"
        ? (methods.getText?.() ?? "")
        : type === "checkbox"
          ? String(methods.isChecked?.() ?? false)
          : type === "choice"
            ? (methods.getSelected?.()[0] ?? "")
            : "";
    return {
      name: methods.getName(),
      type,
      options: methods.getOptions?.() ?? [],
      value,
    };
  });
}

export async function fillPdfFormFields(
  bytes: Uint8Array,
  values: Record<string, string>,
): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const document = await PDFDocument.load(bytes);
  const form = document.getForm();

  for (const [name, value] of Object.entries(values)) {
    const field = getFieldMethods(form.getField(name));
    if (field.setText) {
      field.setText(value);
    } else if (field.check && field.uncheck) {
      if (value === "true") field.check();
      else field.uncheck();
    } else if (field.select) {
      if (value) field.select(value);
    } else {
      throw new Error(`The field “${name}” cannot be edited by this tool.`);
    }
  }

  return document.save();
}

export async function fillPdfFormField(
  bytes: Uint8Array,
  fieldName: string,
  value: string,
): Promise<Uint8Array> {
  return fillPdfFormFields(bytes, { [fieldName]: value });
}

export async function flattenPdfForm(
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const document = await PDFDocument.load(bytes);
  document.getForm().flatten();
  return document.save();
}
