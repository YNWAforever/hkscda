export type PartnerLogo = {
  id: string;
  name: string;
  imagePath: string;
  /** Public URL of the stored image, derived from the bucket. */
  imageUrl: string;
  width: number;
  height: number;
  sortOrder: number;
  isActive: boolean;
};

/** One logo as the public home page renders it. */
export type PublicPartnerLogo = {
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
};

export type PartnerLogoCommand =
  | { action: "save"; logo: PartnerLogoSaveInput }
  | { action: "toggle"; id: string; active: boolean }
  | { action: "delete"; id: string }
  | { action: "reorder"; ids: string[] };

export type PartnerLogoSaveInput = {
  id?: string;
  name: string;
  imagePath: string;
  width: number;
  height: number;
  sortOrder: number;
  isActive: boolean;
};
