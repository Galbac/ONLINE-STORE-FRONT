import qrcode from "qrcode-generator";
import { getInstallUrl } from ".";

export const createInstallQr = (origin: string, path?: string): { url: string; image: string } => {
  const url = path ? new URL(path, origin).href : getInstallUrl(origin);
  const code = qrcode(0, "M");
  code.addData(url);
  code.make();
  return {
    url,
    image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(code.createSvgTag({ cellSize: 4, margin: 16, scalable: true }))}`,
  };
};
