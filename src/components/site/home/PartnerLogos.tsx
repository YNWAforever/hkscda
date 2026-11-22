import astkatta from "@/assets/partners/astkatta.jpg";
import brabanconne from "@/assets/partners/brabanconne.png";
import buddyBites from "@/assets/partners/buddy-bites.png";
import catPlus from "@/assets/partners/cat-plus.png";
import mapleVet from "@/assets/partners/maple-vet.png";
import primeview from "@/assets/partners/primeview.png";
import strayless from "@/assets/partners/strayless.jpg";

const partners = [
  { name: "Maple Vet", logo: mapleVet, width: 106, height: 106 },
  { name: "景峰動物醫療中心", logo: primeview, width: 106, height: 106 },
  { name: "CAT PLUS", logo: catPlus, width: 106, height: 106 },
  { name: "Buddy Bites", logo: buddyBites, width: 106, height: 106 },
  { name: "Brabançonne", logo: brabanconne, width: 230, height: 153 },
  { name: "ástkatta", logo: astkatta, width: 230, height: 153 },
  { name: "浪浪 Strayless", logo: strayless, width: 230, height: 153 },
];

export function PartnerLogos() {
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-4 lg:grid-cols-7">
      {partners.map(({ name, logo, width, height }) => (
        <li
          key={name}
          className="flex h-28 min-w-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
        >
          <img
            src={logo}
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

export function TrustedPartners() {
  return (
    <section className="section section-warm" aria-labelledby="trusted-partners-title">
      <div className="public-container">
        <h2 id="trusted-partners-title" className="mb-6" data-reveal>
          鳴謝及信賴伙伴
        </h2>
        <PartnerLogos />
      </div>
    </section>
  );
}
