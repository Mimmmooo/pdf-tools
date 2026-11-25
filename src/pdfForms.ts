interface FormFieldMethods {
  getName(): string;
  setText?: (value: string | undefined) => void;
  check?: () => void;
  uncheck?: () => void;
  select?: (value: string | string[]) => void;
  getOptions?: () => string[];
}

export interface PdfFormFieldInfo {
  name: string;
  type: "text" | "checkbox" | "choice" | "unsupported";
  options: string[];
}

function getFieldMethods(field: unknown): FormFieldMethods {
  return field as FormFieldMethods;
}

export async function listPdfFormFields(
  bytes: Uint8Array,
): Promise<PdfFormFieldInfo[]> {
  const { PDFDocument } = await import("pdf-lib");
  const document = await PDFDocument.load(bytes);
  const form = document.getForm();

  return form.getFields().map((field) => {
    const methods = getFieldMethods(field);
    const type = methods.setText
      ? "text"
      : methods.check && methods.uncheck
        ? "checkbox"
        : methods.select
          ? "choice"
          : "unsupported";
    return {
      name: methods.getName(),
      type,
      options: methods.getOptions?.() ?? [],
    };
  });
}

export async function fillPdfFormField(
  bytes: Uint8Array,
  fieldName: string,
  value: string,
): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const document = await PDFDocument.load(bytes);
  const form = document.getForm();
  const field = getFieldMethods(form.getField(fieldName));

  if (field.setText) {
    field.setText(value);
  } else if (field.check && field.uncheck) {
    if (value === "true") field.check();
    else field.uncheck();
  } else if (field.select) {
    field.select(value);
  } else {
    throw new Error(`The field “${fieldName}” cannot be edited by this tool.`);
  }

  return document.save();
}

export async function flattenPdfForm(
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const document = await PDFDocument.load(bytes);
  document.getForm().flatten();
  return document.save();
}
