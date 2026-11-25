import { isReceiptEligible } from "../../../lib/donations/domain";
import type { DonationHistoryRow, SupporterDetail } from "../../../lib/crm/types";

type ReceiptHistory = Pick<SupporterDetail, "receipts">;

/** The issued receipt that already covers this donation, if any. */
export function receiptForDonation(data: ReceiptHistory, donationId: string) {
  return data.receipts.find(
    (receipt) => receipt.status === "issued" && receipt.donationIds.includes(donationId),
  );
}

/**
 * Whether the supporter screen may offer "Issue receipt" for a donation (OPS-03).
 * Match the server eligibility rule using the amount retained after refunds.
 */
export function canIssueReceipt(data: ReceiptHistory, donation: DonationHistoryRow) {
  return (
    donation.status === "succeeded" &&
    !receiptForDonation(data, donation.id) &&
    isReceiptEligible({
      amountCents: donation.amountCents - (donation.refundedCents ?? 0),
      receiptRequested: donation.receiptRequested,
    })
  );
}
