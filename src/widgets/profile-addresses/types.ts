export interface Address {
  hasPhoto?: boolean;
  photo?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  id: string;
  title?: string | undefined;
  city: string;
  street: string;
  house: string;
  building?: string | undefined;
  apartment?: string | undefined;
  entrance?: string | undefined;
  floor?: string | undefined;
  intercom?: string | undefined;
  comment?: string | undefined;
  isDefault: boolean;
}
