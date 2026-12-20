import {
  Activity,
  BadgePercent,
  Bell,
  ClipboardList,
  FileText,
  FolderTree,
  Headphones,
  Images,
  LayoutDashboard,
  MessageSquare,
  Package,
  PackageCheck,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  TicketPercent,
  Truck,
  Users,
} from "lucide-react";
import { ROUTES } from "@/shared/config";

export interface AdminNavigationItem {
  href: string;
  icon: typeof LayoutDashboard;
  label: string;
  requiredPermissions: string[];
  allowedRoles?: string[];
  hiddenInMenu?: boolean;
}

export interface AdminNavigationGroup {
  id: string;
  title: string;
  items: AdminNavigationItem[];
}

export const adminNavigationGroups: AdminNavigationGroup[] = [
  {
    id: "operations",
    title: "Операции",
    items: [
      {
        href: ROUTES.ADMIN_DASHBOARD,
        icon: LayoutDashboard,
        label: "Панель управления",
        requiredPermissions: ["admin:dashboard:read"],
      },
      {
        href: ROUTES.ADMIN_ORDERS,
        icon: ClipboardList,
        label: "Заказы",
        requiredPermissions: ["admin:orders:read"],
      },
      {
        href: ROUTES.ADMIN_ORDERS_ASSEMBLY,
        icon: PackageCheck,
        label: "Сборка",
        requiredPermissions: ["admin:orders:pick"],
      },
      {
        href: ROUTES.ADMIN_ORDERS_COURIER,
        icon: Truck,
        label: "Курьер",
        requiredPermissions: ["admin:orders:deliver"],
      },
      {
        href: ROUTES.ADMIN_FEEDBACK,
        icon: Headphones,
        label: "Поддержка",
        requiredPermissions: [],
        allowedRoles: ["admin", "manager"],
      },
      {
        href: ROUTES.ADMIN_REVIEWS,
        icon: MessageSquare,
        label: "Отзывы",
        requiredPermissions: [],
        allowedRoles: ["admin", "manager"],
      },
    ],
  },
  {
    id: "catalog_marketing",
    title: "Каталог и маркетинг",
    items: [
      {
        href: ROUTES.ADMIN_PRODUCTS,
        icon: Package,
        label: "Товары",
        requiredPermissions: ["admin:products:read"],
      },
      {
        href: ROUTES.ADMIN_CATEGORIES,
        icon: FolderTree,
        label: "Категории",
        requiredPermissions: ["admin:categories:read"],
      },
      {
        href: ROUTES.ADMIN_DELIVERY,
        icon: Truck,
        label: "Доставка",
        requiredPermissions: ["admin:delivery:read"],
      },
      {
        href: ROUTES.ADMIN_DISCOUNTS,
        icon: BadgePercent,
        label: "Скидки",
        requiredPermissions: ["admin:discounts:read"],
      },
      {
        href: ROUTES.ADMIN_PROMO_CODES,
        icon: TicketPercent,
        label: "Промокоды",
        requiredPermissions: ["admin:promo_codes:read"],
      },
      {
        href: ROUTES.ADMIN_BANNERS,
        icon: Sparkles,
        label: "Баннеры",
        requiredPermissions: ["admin:settings:read"],
      },
    ],
  },
  {
    id: "system",
    title: "Система",
    items: [
      {
        href: ROUTES.ADMIN_USERS,
        icon: Users,
        label: "Пользователи",
        requiredPermissions: ["admin:users:read"],
      },
      {
        href: ROUTES.ADMIN_STAFF,
        icon: Shield,
        label: "Сотрудники",
        requiredPermissions: ["admin:staff:read"],
      },
      {
        href: ROUTES.ADMIN_INTEGRATION_1C,
        icon: RefreshCw,
        label: "1С Синхронизация",
        requiredPermissions: ["admin:integration_1c:read"],
      },
      {
        href: ROUTES.ADMIN_NOTIFICATIONS,
        icon: Bell,
        label: "Уведомления",
        requiredPermissions: ["admin:notifications:read"],
      },
      {
        href: ROUTES.ADMIN_UPLOADS,
        icon: Images,
        label: "Медиатека",
        requiredPermissions: ["admin:uploads:create"],
      },
      {
        href: ROUTES.ADMIN_LEGAL_DOCUMENTS,
        icon: FileText,
        label: "Оферта и документы",
        requiredPermissions: ["admin:settings:read"],
      },
      {
        href: ROUTES.ADMIN_SYSTEM_HEALTH,
        hiddenInMenu: true,
        icon: Activity,
        label: "Состояние системы",
        requiredPermissions: ["admin:settings:read"],
      },
      {
        href: ROUTES.ADMIN_SETTINGS,
        icon: Settings,
        label: "Настройки",
        requiredPermissions: ["admin:settings:read"],
      },
    ],
  },
];

// Flat export for backwards compatibility
export const adminNavigationItems = adminNavigationGroups.flatMap((g) => g.items);
