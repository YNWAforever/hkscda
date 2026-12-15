import { originalPartnerLogos } from "@/lib/site/partnerLogos/originals";
import type { PublicPartnerLogo } from "@/lib/site/partnerLogos/types";
import { publicImageTransformsEnabled, publicImageUrl } from "@/lib/animals/publicImageSources";

export function PartnerLogos({ logos }: { logos?: PublicPartnerLogo[] } = {}) {
  const partners = logos ?? originalPartnerLogos;
  const env = typeof import.meta.env === "undefined" ? undefined : import.meta.env;
  const transformsEnabled = publicImageTransformsEnabled(env?.VITE_PUBLIC_IMAGE_TRANSFORMS);
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-4 lg:grid-cols-7">
      {partners.map(({ id, name, url, width, height }) => (
        <li
          key={id}
          className="flex h-28 min-w-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
        >
          <img
            src={publicImageUrl(
              url,
              env?.VITE_SUPABASE_URL,
              { width: 212, height: 212, resize: "contain" },
              { enabled: transformsEnabled },
            )}
            alt={name}
            width={width}
            height={height}
            loading="lazy"
            decoding="async"
            className="max-h-full w-auto max-w-full object-contain"
          />
        </li>
      ))}
    </ul>
  );
}

export function TrustedPartners({ logos }: { logos?: PublicPartnerLogo[] }) {
  if (logos?.length === 0) return null;
  return (
    <section className="section section-warm" aria-labelledby="trusted-partners-title">
      <div className="public-container">
        <h2 id="trusted-partners-title" className="mb-6" data-reveal>
          鳴謝及信賴伙伴
        </h2>
        <PartnerLogos logos={logos} />
      </div>
    </section>
  );
}
