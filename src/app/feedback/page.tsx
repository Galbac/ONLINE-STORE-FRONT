"use client";

import { SupportError, supportRequest } from "@/shared/api/supportSocket";

import { TicketThread, type Thread } from "./TicketThread";
import { TicketHistory } from "./TicketHistory";
import { Select } from "@/shared/ui/select";
import { PhotoViewer } from "@/shared/ui/FeedbackPhoto";
import { photoLimit, useReplyPhotos } from "@/shared/ui/ReplyPhotos";

import { Suspense, useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Headphones,
  ImageIcon,
  Loader2,
  Mail,
  MapPin,
  MessageSquareText,
  Phone,
  PhoneCall,
  Send,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import { ensureAccessToken, extractErrorMessage } from "@/shared/api";
import { accessTokenOwner } from "@/shared/lib/auth-token";
import { cn, ROUTES } from "@/shared/config";
import { formatPhoneMask, handlePhoneInputChange, normalizePhoneNumber } from "@/shared/lib/format/phone";
import { AuthGuard, Button, Container, getStoredAccessToken, PageLoading } from "@/shared/ui";
import { authApi, type CurrentUserResponse } from "@/entities/auth";
import { orderApi } from "@/entities/order";
import { useStoreBranch } from "@/entities/delivery";
import { useDynamicStoreInfo, useStoreSettings } from "@/entities/settings";
import { Footer } from "@/widgets/footer";

const FEEDBACK_SUBJECT_OPTIONS = [
  "Качество продуктов или срок годности",
  "Вопрос по доставке или курьеру",
  "Возврат средств или чек",
  "Работа сайта / приложения",
  "Другой вопрос",
] as const;

interface SubmittedTicketInfo {
  thread?: Thread;
  ticketNumber: string;
  subject: string;
  name: string;
  email: string;
  phone?: string | undefined;
  orderId?: string | undefined;
  photosCount: number;
}

interface FeedbackCreatePayload {
  name: string;
  email: string | null;
  phone: string | null;
  subject: string;
  message: string;
  order_id: number | null;
  attachments: { filename: string; mime_type: string; content_base64: string }[];
}

interface FeedbackResponsePayload extends Thread {
  can_reply_in_app: boolean;
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  subject: string;
  message: string;
  order_id: number | null;
  status: string;
  created_date: string;
  attachments: { id: number; filename: string; mime_type: string; size: number }[];
}

export default function FeedbackPage() {
  return <Suspense fallback={<PageLoading />}><FeedbackContent /></Suspense>;
}

function FeedbackContent() {
  const params = useSearchParams();
  const ticket = params.get("ticket");
  const [owner, setOwner] = useState<string | null>();
  useEffect(() => {
    const sync = () => setOwner(accessTokenOwner(getStoredAccessToken()));
    const onStorage = (event: StorageEvent) => {
      if (event.key === "access_token" || event.key === null) sync();
    };
    sync();
    window.addEventListener("grocery-auth-changed", sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("grocery-auth-changed", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  if (owner === undefined) return <PageLoading />;
  const page = Number(params.get("page"));
  const historyPage = Number.isSafeInteger(page) && page > 1 ? page : 1;
  if (ticket === null && params.get("history") === "1") {
    return (
      <>
        <AuthGuard key={owner} fallback={<PageLoading />}>
          {owner ? <TicketHistory key={historyPage} page={historyPage} owner={owner} /> : <PageLoading />}
        </AuthGuard>
        <Footer />
      </>
    );
  }
  if (ticket === null) {
    const raw = params.get("order_id") ?? "";
    const order = /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? raw : "";
    const receipt = Boolean(order) && params.get("topic") === "receipt";
    const form = <FeedbackForm key={`${owner}:${order}:${receipt}`} owner={owner} order={order} receipt={receipt} />;
    return order ? <AuthGuard key={owner} fallback={<PageLoading />}>{form}</AuthGuard> : form;
  }
  const id = Number(ticket);
  return (
    <>
      <AuthGuard key={owner} fallback={<PageLoading />}>
        <main className="mx-auto min-h-[65vh] max-w-2xl space-y-4 px-4 py-6 [overflow-wrap:anywhere]">
          <Link href={ROUTES.FEEDBACK_HISTORY + (historyPage > 1 ? "&page=" + historyPage : "")}
            prefetch={false} className="text-accent-primary inline-flex min-h-11 items-center gap-2 font-semibold">
            <ArrowLeft size={18} /> Мои обращения
          </Link>
          {Number.isSafeInteger(id) && id > 0 ? (
            <>
              <h1 className="text-2xl font-bold">Обращение #POB-{String(id).padStart(6, "0")}</h1>
              <TicketThread key={id} ticketId={id} />
            </>
          ) : <p role="alert">Некорректная ссылка на обращение.</p>}
        </main>
      </AuthGuard>
      <Footer />
    </>
  );
}

function FeedbackForm({ owner, order, receipt }: { owner: string | null; order: string; receipt: boolean }) {
  const { settings, phone: storePhone, phoneHref: storePhoneHref, email: storeEmail, city, workingHours } = useDynamicStoreInfo();
  const configured = settings?.mobile_home?.support_topics;
  const loadingTopics = useStoreSettings(state => state.isLoading) && !settings;
  const currentTopics: readonly string[] = configured?.length ? configured : FEEDBACK_SUBJECT_OPTIONS;
  const point = useStoreBranch(state => state.selectedStore);
  const storeCity = point?.city || city;
  const storeWorkingHours = point?.working_hours || workingHours;
  const [profile, setProfile] = useState<CurrentUserResponse | null>(null);
  const [editedName, setName] = useState<string>();
  const [editedEmail, setEmail] = useState<string>();
  const [editedPhone, setPhone] = useState<string>();
  const name = editedName ?? profile?.name ?? "";
  const email = editedEmail ?? profile?.email ?? "";
  const phone = editedPhone ?? formatPhoneMask(profile?.phone);
  const [selectedTopic, setSubject] = useState<string>();
  // A settings refresh must not discard an explicit choice in an open draft.
  const topics = selectedTopic && !currentTopics.includes(selectedTopic) ? [selectedTopic, ...currentTopics] : currentTopics;
  const suggested = receipt ? topics.find(topic => /чек/i.test(topic)) ?? topics.find(topic => /^другое$/i.test(topic)) : "";
  const subject = topics.find(topic => topic === (selectedTopic ?? suggested)) ?? "";
  const [linkedNumber, setLinkedNumber] = useState<string | null>();
  const [editedOrder, setEditedOrder] = useState<string>();
  const orderLabel = editedOrder ?? (linkedNumber === null ? order : linkedNumber ?? "");
  const reference = editedOrder?.trim().replace(/^[№#]\s*/, "") ?? order;
  const numericOrder = /^\d+$/.test(reference);
  const [message, setMessage] = useState(receipt ? "Помогите получить чек по этому заказу." : "");
  const [agreement, setAgreement] = useState(false);

  const album = useReplyPhotos();
  const { items: photos, error: photoError } = album;
  const [preview, setPreview] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Validation & status state
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [isSuccess, setIsSuccess] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState<SubmittedTicketInfo | null>(null);
  const confirmationRef = useRef<HTMLHeadingElement>(null);
  const [copyState, setCopyState] = useState<"idle" | "pending" | "copied" | "failed">("idle");
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const token = getStoredAccessToken();
    if (!owner || !token) return;
    let active = true;
    void authApi.getMe(token).then(user => {
      if (active && String(user.id) === owner && user.role === "customer") setProfile(user);
    }).catch(() => {
      // The form can still be completed manually.
    });
    if (order) {
      void orderApi.getStatus(Number(order), token).then(status => {
        if (active) setLinkedNumber(status.order_number || null);
      }).catch(() => {
        if (active) setLinkedNumber(null);
      });
    }
    return () => { active = false; };
  }, [owner, order]);

  useEffect(() => {
    if (!submittedTicket) return;
    confirmationRef.current?.focus({ preventScroll: true });
    confirmationRef.current?.scrollIntoView({ block: "start" });
  }, [submittedTicket]);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) clearTimeout(copyTimer.current);
    };
  }, []);

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const masked = handlePhoneInputChange(e.target.value, phone);
    setPhone(masked);
    if (formErrors.phone) {
      setFormErrors((prev) => ({ ...prev, phone: "" }));
    }
  };

  const photosLocked = isPending || album.busy;
  const processIncomingFiles = (files: FileList) => {
    if (!photosLocked) void album.add(Array.from(files));
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processIncomingFiles(e.dataTransfer.files);
    }
  };

  const validationErrors = () => {
    const errors: Record<string, string> = {};

    if (Array.from(name.trim()).length < 2) {
      errors.name = "Укажите ваше имя (не менее 2 символов)";
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!profile && !email.trim()) {
      errors.email = "Укажите контактный email для связи и ответа";
    } else if (email.trim() && !emailRegex.test(email.trim())) {
      errors.email = "Введите корректный email (например, name@example.com)";
    }

    if (phone.trim()) {
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 11) {
        errors.phone = "Введите полный номер телефона (+7 (999) 000-00-00)";
      }
    }

    if (reference && numericOrder && (!Number.isSafeInteger(Number(reference)) || Number(reference) < 1)) {
      errors.orderId = "Проверьте номер заказа.";
    } else if (reference && !numericOrder && !owner) {
      errors.orderId = "Войдите, чтобы выбрать заказ по полному номеру, или оставьте поле пустым.";
    } else if (editedOrder?.trim() && !reference) {
      errors.orderId = "Укажите номер после знака №.";
    }

    if (!subject) {
      errors.subject = "Выберите тему обращения";
    }

    if (Array.from(message.trim()).length < 5) {
      errors.message = "Опишите ваш вопрос или ситуацию подробнее (не менее 5 символов)";
    }

    if (!agreement) {
      errors.agreement = "Необходимо дать согласие на обработку персональных данных (152-ФЗ)";
    }

    return errors;
  };
  const issues = validationErrors();
  const ready = !loadingTopics && !photosLocked && !Object.keys(issues).length;

  const checkField = (key: string) => {
    const issue = issues[key];
    if (issue) setFormErrors(prev => ({ ...prev, [key]: issue }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (photosLocked) return;
    const form = e.currentTarget;
    const revealError = () => requestAnimationFrame(() => {
      const field = form.querySelector<HTMLElement>('[aria-invalid="true"]');
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "center" });
    });
    if (!ready) {
      setFormErrors(issues);
      setErrorMsg("");
      revealError();
      return;
    }

    startTransition(async () => {
      setErrorMsg("");
      try {
        const finalMessage = message.trim();
        const token = await ensureAccessToken();
        if (accessTokenOwner(token) !== owner) {
          setErrorMsg("Аккаунт изменился. Проверьте данные перед отправкой.");
          return;
        }
        if (!token && (profile || !email.trim())) {
          setErrorMsg("Войдите снова, чтобы получить ответ в личном кабинете, или укажите почту.");
          return;
        }
        let orderId = numericOrder ? Number(reference) : null;
        if (reference && !numericOrder && token) {
          const orders = await orderApi.getProfileOrders({ q: reference }, token);
          const match = orders.items.find(item => item.order_number.toLowerCase() === reference.toLowerCase());
          if (!match) {
            revealError();
            setFormErrors({ orderId: "Такого номера нет в ваших заказах. Проверьте его или оставьте поле пустым." });
            document.getElementById("feedback-order-id")?.focus();
            return;
          }
          if (accessTokenOwner(getStoredAccessToken()) !== owner) return;
          orderId = match.id;
        }
        const res = await supportRequest<FeedbackResponsePayload>(
          "create", token ?? "",
          {
            name: name.trim(),
            email: email.trim() || null,
            phone: phone.trim() ? normalizePhoneNumber(phone) : null,
            subject: subject,
            message: finalMessage,
            order_id: orderId,
            attachments: album.attachments(),
          } satisfies FeedbackCreatePayload,
        );

        const ticketNum = String(res.id).padStart(6, "0");

        setSubmittedTicket({
          ...(res.can_reply_in_app ? { thread: res } : {}),
          ticketNumber: `#POB-${ticketNum}`,
          subject: res.subject,
          name: res.name,
          email: res.email ?? email.trim(),
          phone: res.phone ?? undefined,
          orderId: res.order_number ?? res.order_id?.toString(),
          photosCount: res.attachments.length,
        });

        album.clear();
        setPreview(null);
        setIsSuccess(true);
      } catch (error) {
        if (error instanceof SupportError) {
          const errors: Record<string, string> = {};
          for (const { loc, msg } of error.detail) {
            const key = loc[1] === "order_id" ? "orderId" : loc[1];
            if (key && ["name", "email", "phone", "message", "subject", "orderId"].includes(key)) errors[key] = msg;
          }
          if (Object.keys(errors).length) {
            setFormErrors(errors);
            revealError();
            return;
          }
        }
        setErrorMsg(extractErrorMessage(error, "Не удалось отправить обращение. Проверьте данные и повторите попытку."));
      }
    });
  };

  const handleCopyTicket = async () => {
    if (!submittedTicket || copyState === "pending") return;
    if (copyTimer.current !== null) clearTimeout(copyTimer.current);
    setCopyState("pending");
    try {
      await navigator.clipboard.writeText(submittedTicket.ticketNumber);
      setCopyState("copied");
      copyTimer.current = setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("failed");
    }
  };

  const handleResetForm = () => {
    setPreview(null);
    album.clear();
    setName(undefined);
    setEmail(undefined);
    setPhone(undefined);
    setSubject("");
    setEditedOrder("");
    setMessage("");
    setAgreement(false);
    setFormErrors({});
    setErrorMsg("");
    if (copyTimer.current !== null) clearTimeout(copyTimer.current);
    setCopyState("idle");
    setSubmittedTicket(null);
    setIsSuccess(false);
  };

  const keepDraft = !isSuccess && Boolean(message.trim() || photos.length || agreement || photosLocked ||
    [selectedTopic, editedName, editedEmail, editedPhone, editedOrder].some(value => value !== undefined));

  return (
    <>
      <main className="min-h-[70vh] bg-slate-50/50 py-10 [overflow-wrap:anywhere]">
        <Container className="max-w-5xl space-y-8">
          {/* Header navigation & title */}
          <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-6">
            <Link
              href={order ? ROUTES.PROFILE_ORDER(order) : ROUTES.HOME}
              prefetch={false}
              className="inline-flex h-10 min-h-[40px] min-w-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 shadow-xs transition-all hover:border-emerald-300 hover:bg-slate-50 hover:text-emerald-700 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <ArrowLeft size={16} className="shrink-0 text-slate-500" />
              <span>{order ? "К заказу" : "На главную"}</span>
            </Link>
            {owner && (
              <Link
                href={ROUTES.FEEDBACK_HISTORY}
                prefetch={false}
                target={keepDraft ? "_blank" : undefined}
                rel={keepDraft ? "noopener noreferrer" : undefined}
                title={keepDraft ? "Откроем в новой вкладке, чтобы сохранить ваш текст" : undefined}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 sm:order-last sm:text-sm"
              >
                <MessageSquareText aria-hidden size={16} /> Мои обращения
              </Link>
            )}
            <div className="w-full sm:w-auto sm:flex-1">
              <h1 className="text-2xl sm:text-3xl font-black text-slate-900">Служба поддержки</h1>
              <p className="text-xs text-slate-500">Задайте вопрос или расскажите, что случилось с заказом</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
            {/* Form Column */}
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
              {isSuccess && submittedTicket ? (
                /* Подтверждение обращения */
                <div className="space-y-6 py-4 animate-in fade-in-0 duration-300">
                  <div className="text-center space-y-3">
                    <span className="mx-auto flex size-16 items-center justify-center rounded-3xl bg-emerald-50 text-emerald-600 shadow-xs">
                      <CheckCircle2 size={38} className="animate-in zoom-in-50 duration-300" />
                    </span>
                    <h2 ref={confirmationRef} tabIndex={-1} className="scroll-mt-44 text-2xl font-black text-slate-900">Ваше обращение принято!</h2>
                    <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                      {submittedTicket.thread ? "Ответ появится в этой переписке." : "Служба поддержки получила ваш вопрос."}
                    </p>
                  </div>

                  {/* Ticket Badge */}
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4">
                    <div className="space-y-0.5 text-center sm:text-left">
                      <span className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider">
                        Номер обращения
                      </span>
                      <div className="font-mono text-lg sm:text-xl font-black text-emerald-700 tracking-wider">
                        {submittedTicket.ticketNumber}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyTicket}
                      disabled={copyState === "pending"}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-700 shadow-2xs transition hover:bg-emerald-50 active:scale-95 cursor-pointer"
                      title="Скопировать номер"
                    >
                      {copyState === "copied" ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                      <span aria-live="polite">{copyState === "copied" ? "Скопировано!" : "Скопировать"}</span>
                    </button>
                  </div>

                  {copyState === "failed" && (
                    <p role="alert" className="text-sm text-rose-700">Не удалось скопировать номер. Выделите его и скопируйте вручную.</p>
                  )}
                  {submittedTicket.thread ? <TicketThread ticketId={submittedTicket.thread.id} initial={submittedTicket.thread} /> : (
                  <div className="rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 to-indigo-50/50 p-4 sm:p-5 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-blue-900">
                      <Mail size={16} className="text-blue-600 shrink-0" />
                      <span>Как вы получите ответ</span>
                    </div>
                    <p className="text-xs text-blue-800/90 leading-relaxed">
                      Оператор ответит вам на email <span className="font-bold">{submittedTicket.email}</span>
                      {submittedTicket.phone ? (
                        <> или свяжется по телефону <span className="font-bold">{formatPhoneMask(submittedTicket.phone)}</span></>
                      ) : null}.
                    </p>
                  </div>
                  )}

                  {/* Summary of dispute / request */}
                  <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4 text-xs space-y-2 text-slate-600">
                    <div className="flex flex-col gap-1 border-b border-slate-200/60 pb-1.5 sm:flex-row sm:justify-between sm:gap-3">
                      <span className="shrink-0 text-slate-600">Тема:</span>
                      <span className="font-semibold text-slate-800 sm:text-right">{submittedTicket.subject}</span>
                    </div>
                    <div className="flex flex-col gap-1 border-b border-slate-200/60 pb-1.5 sm:flex-row sm:justify-between sm:gap-3">
                      <span className="shrink-0 text-slate-600">Заявитель:</span>
                      <span className="min-w-0 font-semibold text-slate-800 sm:text-right">{submittedTicket.name}</span>
                    </div>
                    {submittedTicket.orderId && (
                      <div className="flex flex-col gap-1 border-b border-slate-200/60 pb-1.5 sm:flex-row sm:justify-between sm:gap-3">
                        <span className="shrink-0 text-slate-600">Номер заказа:</span>
                        <span className="font-semibold text-slate-800">№ {submittedTicket.orderId}</span>
                      </div>
                    )}
                    {submittedTicket.photosCount > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Прикреплено фото:</span>
                        <span className="font-semibold text-emerald-700">{submittedTicket.photosCount} {submittedTicket.photosCount === 1 ? "файл" : "файла"}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 text-center">
                    <Button onClick={handleResetForm} variant="secondary" className="h-10 text-xs font-bold">
                      Отправить еще одно обращение
                    </Button>
                  </div>
                </div>
              ) : (
                /* FORM */
                <form onSubmit={handleSubmit} noValidate className="space-y-5">
                  <div className="border-b border-slate-100 pb-3">
                    <h2 className="text-lg font-bold text-slate-900">{receipt ? "Получить чек" : "Написать в поддержку"}</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Поля со звёздочкой обязательны.
                    </p>
                  </div>

                  {/* Name and Email */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="feedback-name" className="block text-xs font-semibold text-slate-700 mb-1">
                        Ваше имя <span className="text-rose-500">*</span>
                      </label>
                      <input
                        aria-invalid={Boolean(formErrors.name)}
                        aria-describedby={formErrors.name ? "feedback-name-error" : undefined}
                        id="feedback-name"
                        onBlur={() => checkField("name")}
                        maxLength={255}
                        className={cn(
                          "w-full rounded-xl border bg-slate-50/50 p-3 text-xs outline-none transition focus:bg-white",
                          formErrors.name
                            ? "border-rose-300 focus:border-rose-500 focus:ring-1 focus:ring-rose-400"
                            : "border-slate-200 focus:border-emerald-500",
                        )}
                        placeholder="Иван Иванов"
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: "" }));
                        }}
                        autoComplete="name"
                      />
                      {formErrors.name && (
                        <p id="feedback-name-error" className="mt-1 text-[11px] font-medium text-rose-700 flex items-center gap-1">
                          <AlertCircle size={12} />
                          {formErrors.name}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="feedback-email" className="block text-xs font-semibold text-slate-700 mb-1">
                        Почта для ответа {!profile && <span className="text-rose-500">*</span>}
                      </label>
                      <input
                        aria-invalid={Boolean(formErrors.email)}
                        aria-describedby={formErrors.email ? "feedback-email-error" : undefined}
                        id="feedback-email"
                        onBlur={() => checkField("email")}
                        maxLength={255}
                        type="email"
                        className={cn(
                          "w-full rounded-xl border bg-slate-50/50 p-3 text-xs outline-none transition focus:bg-white",
                          formErrors.email
                            ? "border-rose-300 focus:border-rose-500 focus:ring-1 focus:ring-rose-400"
                            : "border-slate-200 focus:border-emerald-500",
                        )}
                        placeholder="ivan@example.com"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (formErrors.email) setFormErrors((prev) => ({ ...prev, email: "" }));
                        }}
                        autoComplete="email"
                      />
                      {profile && (
                        <p className="mt-1.5 text-xs text-slate-600">Ответ придёт в личный кабинет. Почта необязательна.</p>
                      )}
                      {formErrors.email && (
                        <p id="feedback-email-error" className="mt-1 text-[11px] font-medium text-rose-700 flex items-center gap-1">
                          <AlertCircle size={12} />
                          {formErrors.email}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Phone and Order ID */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="feedback-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                        Номер телефона
                      </label>
                      <input
                        aria-invalid={Boolean(formErrors.phone)}
                        aria-describedby={formErrors.phone ? "feedback-phone-error" : undefined}
                        id="feedback-phone"
                        type="tel"
                        maxLength={18}
                        className={cn(
                          "w-full rounded-xl border bg-slate-50/50 p-3 text-xs outline-none transition focus:bg-white",
                          formErrors.phone
                            ? "border-rose-300 focus:border-rose-500 focus:ring-1 focus:ring-rose-400"
                            : "border-slate-200 focus:border-emerald-500",
                        )}
                        placeholder="+7 (___) ___-__-__"
                        value={phone}
                        onBlur={() => {
                          if (phone === "+7 (" || phone === "+7") {
                            setPhone("");
                          } else checkField("phone");
                        }}
                        onChange={handlePhoneChange}
                        autoComplete="tel"
                      />
                      {formErrors.phone && (
                        <p id="feedback-phone-error" className="mt-1 text-[11px] font-medium text-rose-700 flex items-center gap-1">
                          <AlertCircle size={12} />
                          {formErrors.phone}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="feedback-order-id" className="block text-xs font-semibold text-slate-700 mb-1">
                        Номер заказа (если есть)
                      </label>
                      <input
                        id="feedback-order-id"
                        onBlur={() => checkField("orderId")}
                        type="text"
                        inputMode={owner ? "text" : "numeric"}
                        autoComplete="off"
                        maxLength={52}
                        readOnly={isPending}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs outline-none transition focus:border-emerald-500 focus:bg-white"
                        placeholder={order && editedOrder === undefined && linkedNumber === undefined ? "Уточняем номер…" : owner ? "Например, ORD-001045" : "Например, 1045"}
                        value={orderLabel}
                        aria-describedby={formErrors.orderId ? "feedback-order-error" : undefined}
                        aria-invalid={Boolean(formErrors.orderId)}
                        onChange={(e) => {
                          setEditedOrder(e.target.value);
                          if (formErrors.orderId) setFormErrors((prev) => ({ ...prev, orderId: "" }));
                        }}
                      />
                      {formErrors.orderId && <p id="feedback-order-error" role="alert" className="mt-1 text-xs text-rose-700">{formErrors.orderId}</p>}
                    </div>
                  </div>

                  {/* Subject Dropdown Select */}
                  <div>
                    <p className="block text-xs font-semibold text-slate-700 mb-1">
                      Тема обращения <span className="text-rose-500">*</span>
                    </p>
                    <Select
                      label="Тема обращения"
                      errorId={formErrors.subject ? "feedback-subject-error" : ""}
                      disabled={loadingTopics}
                      value={subject}
                      onChange={(value) => {
                        setSubject(value);
                        if (formErrors.subject) setFormErrors((prev) => ({ ...prev, subject: "" }));
                      }}
                      options={loadingTopics ? [{ value: "", label: "Загружаем темы…" }] : [{ value: "", label: "Выберите тему обращения" }, ...topics.map((option) => ({ value: option, label: option }))]}
                    />
                    {formErrors.subject && (
                      <p id="feedback-subject-error" className="mt-1 text-[11px] font-medium text-rose-700 flex items-center gap-1">
                        <AlertCircle size={12} />
                        {formErrors.subject}
                      </p>
                    )}
                  </div>

                  {/* Message textarea */}
                  <div>
                    <label htmlFor="feedback-message" className="block text-xs font-semibold text-slate-700 mb-1">
                      Сообщение <span className="text-rose-500">*</span>
                    </label>
                    <textarea
                      aria-invalid={Boolean(formErrors.message)}
                      aria-describedby={formErrors.message ? "feedback-message-error" : undefined}
                      id="feedback-message"
                      onBlur={() => checkField("message")}
                      maxLength={3000}
                      rows={4}
                      className={cn(
                        "w-full rounded-xl border bg-slate-50/50 p-3 text-xs outline-none transition focus:bg-white",
                        formErrors.message
                          ? "border-rose-300 focus:border-rose-500 focus:ring-1 focus:ring-rose-400"
                          : "border-slate-200 focus:border-emerald-500",
                      )}
                      placeholder="Опишите подробно ваш вопрос, проблему с товаром или предложение..."
                      value={message}
                      onChange={(e) => {
                        setMessage(e.target.value);
                        if (formErrors.message) setFormErrors((prev) => ({ ...prev, message: "" }));
                      }}
                    />
                    {formErrors.message && (
                      <p id="feedback-message-error" className="mt-1 text-[11px] font-medium text-rose-700 flex items-center gap-1">
                        <AlertCircle size={12} />
                        {formErrors.message}
                      </p>
                    )}
                  </div>

                  {/* DRAG-AND-DROP PHOTO UPLOAD (E-GROCERY DISPUTES) */}
                  <div className="space-y-3 pt-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                        <ImageIcon size={15} className="text-emerald-600" />
                        Фото товара или чека
                      </label>
                      <span className="text-[11px] font-medium text-slate-400">
                        {photos.length} из {photoLimit}
                      </span>
                    </div>

                    {/* Dropzone */}
                    {photos.length < photoLimit && (
                      <div
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        role="button"
                        tabIndex={photosLocked ? -1 : 0}
                        aria-disabled={photosLocked}
                        aria-label="Выбрать фотографии для обращения"
                        onClick={() => fileInputRef.current?.click()}
                        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); fileInputRef.current?.click(); } }}
                        className={cn(
                          "group relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-600",
                          isDragging
                            ? "border-emerald-500 bg-emerald-50/60 scale-[1.01]"
                            : "border-slate-200 bg-slate-50/40 hover:border-emerald-400 hover:bg-emerald-50/20",
                        )}
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          onClick={(event) => event.stopPropagation()}
                          aria-label="Прикрепить файлы к обращению"
                          multiple
                          accept={album.accept}
                          disabled={photosLocked}
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) {
                              processIncomingFiles(e.target.files);
                              e.target.value = "";
                            }
                          }}
                        />
                        <div className="flex size-11 items-center justify-center rounded-2xl bg-white text-slate-500 shadow-2xs border border-slate-200/80 group-hover:text-emerald-600 group-hover:border-emerald-200 transition">
                          {album.busy ? <Loader2 size={22} className="animate-spin" /> : <UploadCloud size={22} />}
                        </div>
                        <p role="status" className="mt-2.5 text-sm font-semibold text-slate-700">
                          {album.busy ? "Сжимаем фото…" : "Выберите фото или перетащите сюда"}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          До {photoLimit} фото по 20 МБ. JPG, PNG, WebP или HEIC.
                        </p>
                      </div>
                    )}

                    {photoError && (
                      <p role="alert" className="text-[11px] font-medium text-rose-700 flex items-center gap-1">
                        <AlertCircle size={12} />
                        {photoError}
                      </p>
                    )}

                    {preview !== null && (
                      <PhotoViewer start={preview} photos={photos} onClose={() => setPreview(null)} />
                    )}
                    {photos.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                        {photos.map((item, index) => (
                          <div
                            key={item.id}
                            className="group relative flex items-center gap-3 rounded-2xl border border-slate-200/90 bg-white p-2.5 shadow-2xs transition hover:border-emerald-200"
                          >
                            <button type="button" aria-haspopup="dialog" aria-label={`Просмотреть фото ${index + 1}`}
                              onClick={() => setPreview(index)} className="shrink-0 cursor-zoom-in rounded-xl">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={item.url} alt={item.name} className="size-14 rounded-xl object-cover border border-slate-100" />
                            </button>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-800 truncate" title={item.name}>
                                {item.name}
                              </p>
                              <p className="text-xs text-slate-600 mt-0.5">
                                {Math.ceil(item.size / 1024).toLocaleString("ru-RU")} КБ
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={photosLocked}
                              onClick={() => album.remove(item.id)}
                              className="flex size-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition active:scale-90 cursor-pointer shrink-0"
                              title="Удалить фото"
                              aria-label={`Удалить фото ${item.name}`}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 152-FZ Agreement Checkbox */}
                  <div className="space-y-1 pt-1">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        aria-invalid={Boolean(formErrors.agreement)}
                        aria-describedby={formErrors.agreement ? "feedback-agreement-error" : undefined}
                        id="feedback-agreement"
                        checked={agreement}
                        onChange={(e) => {
                          setAgreement(e.target.checked);
                          if (formErrors.agreement) setFormErrors((prev) => ({ ...prev, agreement: "" }));
                        }}
                        className="mt-0.5 size-4 rounded border-slate-300 text-emerald-600 accent-emerald-600 cursor-pointer"
                      />
                      <label
                        htmlFor="feedback-agreement"
                        className="text-xs text-slate-500 leading-normal cursor-pointer select-none"
                      >
                        <span className="text-rose-500 font-bold">* </span>
                        Я согласен на обработку персональных данных в соответствии с{" "}
                        <Link
                          href={ROUTES.PRIVACY}
                          className="text-emerald-600 font-semibold underline hover:text-emerald-700"
                        >
                          Политикой конфиденциальности (152-ФЗ)
                        </Link>
                      </label>
                    </div>
                    {formErrors.agreement && (
                      <p id="feedback-agreement-error" className="text-[11px] font-medium text-rose-700 flex items-center gap-1 pl-6">
                        <AlertCircle size={12} />
                        {formErrors.agreement}
                      </p>
                    )}
                  </div>

                  {errorMsg && (
                    <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-xs font-semibold text-rose-700 flex items-center gap-2">
                      <AlertCircle size={15} className="shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  {/* Submit Button with Loading Spinner */}
                  <div className="flex justify-end pt-2">
                    <Button
                      type="submit"
                      disabled={!ready}
                      className="h-11 px-6 text-xs font-bold gap-2 min-w-[190px]"
                    >
                      {isPending ? (
                        <>
                          <Loader2 size={16} className="animate-spin text-white" />
                          <span>Отправка обращения...</span>
                        </>
                      ) : (
                        <>
                          <Send size={15} />
                          <span>Отправить обращение</span>
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              )}
            </div>

            {/* Sidebar info (Right Column) */}
            <div className="space-y-6">
              {/* Direct Contacts with dynamic data */}
              <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm space-y-4">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Headphones size={18} className="text-emerald-600" />
                  Прямые контакты
                </h3>
                <div className="space-y-3.5 text-xs text-slate-600">
                  {!storePhone && !storeEmail ? <p>Прямые контакты пока не указаны. Вы можете отправить обращение через форму.</p> : null}
                  {storePhone ? <div className="flex items-center gap-2.5">
                    <Phone size={15} className="text-slate-400 shrink-0" />
                    <a
                      href={storePhoneHref}
                      className="font-bold text-slate-800 hover:text-emerald-700 transition"
                    >
                      {storePhone}
                    </a>
                  </div> : null}
                  {storeEmail ? <div className="flex items-center gap-2.5">
                    <Mail size={15} className="text-slate-400 shrink-0" />
                    <a
                      href={`mailto:${storeEmail}`}
                      className="font-bold text-slate-800 hover:text-emerald-700 transition"
                    >
                      {storeEmail}
                    </a>
                  </div> : null}
                  {storeCity || storeWorkingHours ? (
                    <div className="flex items-start gap-2.5">
                      <MapPin size={15} className="text-slate-400 mt-0.5 shrink-0" />
                      <span className="leading-relaxed">
                        {[storeCity, storeWorkingHours].filter(Boolean).join(", ")}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Emergency Dispatcher Banner (Column Height Balancer) */}
              {storePhone ? <div className="rounded-3xl border border-amber-200/90 bg-gradient-to-br from-amber-50/90 via-orange-50/40 to-white p-6 shadow-sm space-y-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-2xl bg-amber-500 text-white shadow-xs shrink-0">
                    <PhoneCall size={18} />
                  </span>
                  <div>
                    <h4 className="text-xs font-black tracking-tight text-amber-950 uppercase">
                      Экстренная связь
                    </h4>
                    <p className="text-[11px] font-bold text-amber-800">
                      Проблема с текущим заказом?
                    </p>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  Если курьер опаздывает или необходимо экстренно откорректировать состав уже выехавшего заказа:
                </p>

                <a
                  href={storePhoneHref}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700 active:scale-95"
                >
                  <Phone size={14} />
                  <span>Позвонить диспетчеру: {storePhone}</span>
                </a>

                <p className="text-[10px] text-slate-400 text-center">
                  Режим работы магазина: {storeWorkingHours || "уточняется"}
                </p>
              </div> : null}

              {/* Quality Guarantee Box */}
              <div className="rounded-3xl bg-gradient-to-br from-emerald-50 to-teal-50 p-6 border border-emerald-100/80 space-y-2">
                <h4 className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                  <ShieldCheck size={16} className="text-emerald-700 shrink-0" />
                  Гарантия качества и свежести
                </h4>
                <p className="text-[11px] leading-relaxed text-emerald-800">
                  Условия возврата и замены товара указаны в публичной оферте. В обращении укажите номер заказа и опишите проблему.
                </p>
              </div>
            </div>
          </div>
        </Container>
      </main>
      <Footer />
    </>
  );
}
