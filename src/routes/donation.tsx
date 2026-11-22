import { createFileRoute, redirect } from "@tanstack/react-router";

import { donateSearchSchema } from "../lib/donations/donateSearch";
import { searchValidator } from "../lib/searchValidator";

export const Route = createFileRoute("/donation")({
  validateSearch: searchValidator(donateSearchSchema),
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/donate", search, statusCode: 307 });
  },
});
