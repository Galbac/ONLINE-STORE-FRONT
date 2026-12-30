import Link from "next/link";
import { PackageSearch } from "lucide-react";
import { ROUTES } from "@/shared/config";

export default function ProductNotFound() {
  return (
    <main className="mx-auto flex min-h-[55vh] max-w-md flex-col items-center justify-center px-5 py-10 text-center">
      <div className="grid size-20 place-items-center rounded-full bg-emerald-50 text-emerald-700">
        <PackageSearch size={36} aria-hidden />
      </div>
      <h1 className="mt-5 text-2xl font-bold text-text-primary">Товар больше недоступен</h1>
      <p className="mt-2 text-sm text-text-secondary">Загляните в каталог, чтобы выбрать другой товар.</p>
      <Link href={ROUTES.CATALOG} className="mt-6 inline-flex min-h-12 items-center rounded-xl bg-emerald-600 px-6 text-sm font-bold text-white hover:bg-emerald-700">
        Перейти в каталог
      </Link>
    </main>
  );
}
