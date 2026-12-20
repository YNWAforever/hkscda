import { createContext } from "react";

export type AdminQuickNavLauncher = { open: () => void };

export const AdminQuickNavContext = createContext<AdminQuickNavLauncher | null>(null);
