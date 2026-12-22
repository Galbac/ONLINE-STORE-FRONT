export interface Address {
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
