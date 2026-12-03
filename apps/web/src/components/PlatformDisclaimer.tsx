"use client";

export type DisclaimerVariant =
  | "platform"        // General marketplace/facilitator role
  | "booking"         // Order builder, payment, escrow
  | "supplier"        // Partner workspace, supplier onboarding
  | "operator"        // Operator profile, KYC
  | "pdi"             // Technician inspection
  | "directory"       // Public directory browsing
  | "payment"         // Payment/escrow specific
  | "dispatch";       // Mobilisation/lowbed

interface PlatformDisclaimerProps {
  variant: DisclaimerVariant;
  className?: string;
}

/** Shared platform disclaimer — reflects the marketplace/facilitator role. */
export default function PlatformDisclaimer({
  variant,
  className = "",
}: PlatformDisclaimerProps) {
  const text = (() => {
    switch (variant) {
      case "platform":
        return (
          <>
            <strong>Abuja Machinery is a marketplace and orchestration platform.</strong> We do not own, operate or maintain the machines, operators or trucks listed here.
            Suppliers, operators and lowbed providers are independent third parties. The platform coordinates availability, verification, inspection, mobilisation and escrowed payment — it does not
            guarantee equipment performance, operator competence beyond document checks, or site outcomes. All contractual relationships are between the customer and the supplier.
          </>
        );

      case "booking":
        return (
          <>
            <strong>Your order is a request, not a guarantee.</strong> Machine availability is confirmed only when every party (supplier, operator, technician) pings back within the hold window.
            Pre-delivery inspection (PDI) is an independent check before dispatch — if the machine fails, it will not be sent to your site. Payment is held in escrow and released to the supplier
            only after verified delivery. The platform does not operate the equipment and is not a party to the hire contract.
          </>
        );

      case "supplier":
        return (
          <>
            <strong>You list and operate your own equipment.</strong> The platform verifies your documents and publishes your listings; it does not find work for you, set your rates, or guarantee bookings.
            You are responsible for machine condition, operator competence, mobilisation safety, and all regulatory compliance. Payouts release from escrow only after the customer confirms delivery — the platform does not advance funds.
          </>
        );

      case "operator":
        return (
          <>
            <strong>Your professional profile is your own.</strong> The platform checks your credentials and publishes your profile to the directory; it does not employ you, assign you to jobs, or guarantee income.
            You are responsible for maintaining valid licences, medicals and competencies. Any work you accept is a direct arrangement with the supplier or customer — the platform only orchestrates the booking and payment flow.
          </>
        );

      case "pdi":
        return (
          <>
            <strong>You act as an independent technician.</strong> The platform assigns inspections and provides the checklist; it does not direct how you perform the check, employ you, or accept liability for the
            inspection result. Your pass/fail decision blocks or clears dispatch. Evidence you upload is stored for the booking parties and audit; do not share it outside the platform.
          </>
        );

      case "directory":
        return (
          <>
            <strong>The directory shows supply that has passed document checks.</strong> Verification confirms the documents exist and are current — it does not guarantee equipment condition, operator skill on the day, or availability.
            Contact the supplier through the platform to confirm real-time status before committing.
          </>
        );

      case "payment":
        return (
          <>
            <strong>Escrow protects both sides.</strong> Your deposit and rental are held by the platform's payment provider until the supplier delivers and the customer confirms. The platform is not a bank and does not
            commingle funds. Payouts release only after the release rules are satisfied (booking complete, PDI passed, no open incident/dispute, reconciliation clear). Refunds follow the published cancellation policy.
          </>
        );

      case "dispatch":
        return (
          <>
            <strong>Mobilisation is arranged, not operated, by the platform.</strong> The lowbed provider is an independent contractor. The platform sequences yard release → load → transit → on-site arrival → handover and
            records milestones as evidence. Delays, route changes, or site access issues are managed between the lowbed provider, supplier and customer — the platform provides visibility, not control.
          </>
        );

      default:
        return null;
    }
  })();

  if (!text) return null;

  return (
    <details className={`disclaimer-card ${className}`} open>
      <summary className="disclaimer-summary">
        <span>⚠</span> Platform disclaimer
      </summary>
      <div className="disclaimer-body">{text}</div>
    </details>
  );
};