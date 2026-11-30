import { lazyRouteComponent } from "@tanstack/react-router";

export const PaymentsPanel = lazyRouteComponent(
  () => import("../../components/admin/donations/PaymentsReconcile"),
  "PaymentsReconcile",
);
