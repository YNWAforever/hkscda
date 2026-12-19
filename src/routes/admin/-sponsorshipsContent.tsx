import { useAdminLanguage } from "../../components/admin/adminI18n";
import { PledgeReviewLane } from "../../components/admin/sponsorship/PledgeReviewLane";
import { SponsorshipProofFocus } from "../../components/admin/sponsorship/SponsorshipProofFocus";

/** The page title is the navigation label, so the two always read the same. */
export function SponsorshipsContent({ focusProof = false }: { focusProof?: boolean } = {}) {
  const { copy } = useAdminLanguage();
  return (
    <div className="p-6">
      <h1 className="mb-4 text-xl font-semibold">{copy.navItems["sponsorship-pledges"]}</h1>
      {focusProof ? <SponsorshipProofFocus /> : <PledgeReviewLane />}
    </div>
  );
}
