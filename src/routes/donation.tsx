import { createFileRoute, redirect } from "@tanstack/react-router";

import { parseDonateSearch } from "../lib/donations/donateSearch";

export const Route = createFileRoute("/donation")({
  validateSearch: parseDonateSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/donate", search, statusCode: 307 });
  },
});
