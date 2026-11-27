export const serializeJsonLd = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");
