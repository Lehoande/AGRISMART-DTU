import { create } from "zustand";

export type SellerFoodSafetyDraft = {
  document_kind: "certificate" | "exemption";
  file_name: string;
  file_data?: string;
  certificate_number?: string;
  issued_by?: string;
  issued_at?: string;
  expires_at?: string;
  exemption_basis?: string;
};

export type SellerSignupDraft = {
  name: string;
  phone: string;
  email: string;
  password: string;
  farm_name: string;
  farm_address: string;
  farm_address_detail: string;
  farm_location: { province: string; district: string; ward: string };
  citizen_id: string;
  citizen_card_date: string;
  id_card_front_url: string;
  id_card_back_url: string;
  bank_account_name: string;
  bank_name: string;
  bank_account_no: string;
  tax_id: string | null;
  food_safety: SellerFoodSafetyDraft;
  mode: "existing-customer" | "new-account";
};

type SellerSignupDraftState = {
  draft: SellerSignupDraft | null;
  setDraft: (draft: SellerSignupDraft) => void;
  clearDraft: () => void;
};

// Keep identity documents and credentials in memory only. Do not persist this
// draft to localStorage/sessionStorage while the user reviews the agreement.
export const useSellerSignupDraft = create<SellerSignupDraftState>((set) => ({
  draft: null,
  setDraft: (draft) => set({ draft }),
  clearDraft: () => set({ draft: null }),
}));
