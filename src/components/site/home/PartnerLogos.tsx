import astkatta from "@/assets/partners/astkatta.jpg";
import brabanconne from "@/assets/partners/brabanconne.png";
import buddyBites from "@/assets/partners/buddy-bites.png";
import catPlus from "@/assets/partners/cat-plus.png";
import mapleVet from "@/assets/partners/maple-vet.png";
import primeview from "@/assets/partners/primeview.png";
import strayless from "@/assets/partners/strayless.jpg";
import type { PublicPartnerLogo } from "@/lib/site/partnerLogos/types";

/**
 * The logos the section shipped with. They stay as the fallback so the home page keeps
 * its partners when the managed list is empty or unavailable.
 */
const fallbackPartners: PublicPartnerLogo[] = [
  { id: "fallback-maple-vet", name: "Maple Vet", url: mapleVet, width: 106, height: 106 },
  {
    id: "fallback-primeview",
    name: "景峰動物醫療中心",
    url: primeview,
    width: 106,
    height: 106,
  },
  { id: "fallback-cat-plus", name: "CAT PLUS", url: catPlus, width: 106, height: 106 },
  { id: "fallback-buddy-bites", name: "Buddy Bites", url: buddyBites, width: 106, height: 106 },
  { id: "fallback-brabanconne", name: "Brabançonne", url: brabanconne, width: 230, height: 153 },
  { id: "fallback-astkatta", name: "ástkatta", url: astkatta, width: 230, height: 153 },
  { id: "fallback-strayless", name: "浪浪 Strayless", url: strayless, width: 230, height: 153 },
];

export function PartnerLogos({ logos }: { logos?: PublicPartnerLogo[] } = {}) {
  const partners = logos && logos.length > 0 ? logos : fallbackPartners;
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-4 lg:grid-cols-7">
      {partners.map(({ id, name, url, width, height }) => (
        <li
          key={id}
          className="flex h-28 min-w-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
        >
          <img
            src={url}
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

export function TrustedPartners({ logos }: { logos?: PublicPartnerLogo[] } = {}) {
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
