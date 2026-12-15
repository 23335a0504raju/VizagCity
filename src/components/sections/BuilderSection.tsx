import { useRef } from 'react';
import { useReveal } from '../../hooks/useReveal';
import { ArrowIcon } from '../ui/icons';

/**
 * About the builder. Everything here comes from the builder's own résumé and portfolio (raju-codes.me,
 * read 2026-12-15); the photo is cropped from the portfolio's cover image. Phone and e-mail are left out.
 */
const LINKS = [
  { label: 'Portfolio', href: 'https://raju-codes.me/' },
  { label: 'GitHub', href: 'https://github.com/23335a0504raju' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/raju-chowdavada-06b734347' },
  { label: 'LeetCode', href: 'https://leetcode.com/u/Raju_Ch8464/' },
  { label: 'Résumé', href: 'https://drive.google.com/file/d/1pbu_Uka126tk0wywoqm3I6EqwHZ3hThT/view?usp=drive_link' },
];

const WORK = [
  { name: 'SmartWay Traffic', stack: 'FastAPI · YOLOv8 · SUMO', href: 'https://smartway-traffic.vercel.app/' },
  { name: 'Campus Colab', stack: 'React · Django REST', href: 'https://campus-colab.vercel.app/' },
  { name: 'Smart Stock', stack: 'React · Django REST · ML forecasting', href: 'https://inventory-pi-smoky.vercel.app/' },
];

const EXPERIENCE = [
  { role: 'Full-Stack Developer Intern', org: 'Spotmies', when: 'Dec 2025 – Jun 2026' },
  { role: 'Frontend Development Intern', org: 'Pit Solutions', when: 'Dec 2022 – May 2023' },
];

const SKILLS = ['React', 'TypeScript', 'Node.js', 'Python', 'Java', 'FastAPI', 'Django REST', 'PostgreSQL', 'Docker', 'AWS'];

export function BuilderSection() {
  const ref = useRef<HTMLElement>(null);
  useReveal(ref);

  return (
    <section ref={ref} id="builder" className="relative mx-auto max-w-[1320px] px-[18px] pb-[84px] sm:px-[clamp(20px,6vw,96px)] sm:pb-[130px]">
      <span className="reveal inline-block text-[13px] font-semibold text-laterite">About the builder</span>
      <div className="reveal glass-edge mt-5 grid overflow-hidden rounded-[32px] bg-card md:grid-cols-[minmax(240px,340px)_1fr]">
        <img
          src={`${import.meta.env.BASE_URL}builder/raju.jpg`}
          alt="Raju Chowdavada"
          width={392}
          height={472}
          loading="lazy"
          className="h-[300px] w-full object-cover object-[50%_20%] md:h-full"
        />
        <div className="p-6 sm:p-9">
          <h2 className="text-[clamp(30px,3.4vw,44px)] leading-[1.05] font-bold tracking-[-0.04em]">
            Raju <em className="font-display font-medium text-laterite italic">Chowdavada</em>
          </h2>
          <p className="mt-1.5 text-[14px] font-semibold text-ink/60">Full-Stack Developer · B.Tech CSE, MVGR College of Engineering, 2026</p>
          <p className="mt-5 max-w-[620px] text-[16px] leading-relaxed text-ink/75">
            Full-stack software engineer and AI builder crafting scalable digital products and interactive web
            experiences. Builds REST APIs and full-stack systems with Java, Python, Node.js and React, deploys
            them on AWS and Vercel, and has solved 450+ problems on LeetCode and CodeChef. Built this map of Vizag
            from open data.
          </p>

          <div className="mt-6 flex flex-wrap gap-1.5">
            {SKILLS.map((s) => (
              <span key={s} className="tile rounded-full px-3 py-1 text-[12.5px] font-semibold text-ink/70">
                {s}
              </span>
            ))}
          </div>

          <div className="mt-8 grid gap-8 lg:grid-cols-2">
            <div>
              <h3 className="mb-2.5 text-xs font-bold tracking-[0.04em] text-ink/50 uppercase">Experience</h3>
              <ul className="space-y-2.5">
                {EXPERIENCE.map((e) => (
                  <li key={e.org} className="flex items-baseline justify-between gap-3 border-t border-ink/10 pt-2.5">
                    <span>
                      <b className="block text-[14.5px] font-semibold">{e.org}</b>
                      <span className="text-[13px] text-ink/60">{e.role}</span>
                    </span>
                    <span className="flex-none font-mono text-[11.5px] text-ink/45 tabular-nums">{e.when}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-2.5 text-xs font-bold tracking-[0.04em] text-ink/50 uppercase">Selected work</h3>
              <ul className="space-y-2.5">
                {WORK.map((w) => (
                  <li key={w.name} className="border-t border-ink/10 pt-2.5">
                    <a href={w.href} target="_blank" rel="noopener noreferrer" className="group flex items-baseline justify-between gap-3">
                      <span>
                        <b className="block text-[14.5px] font-semibold group-hover:text-teal">{w.name}</b>
                        <span className="text-[13px] text-ink/60">{w.stack}</span>
                      </span>
                      <ArrowIcon className="h-3.5 w-3.5 flex-none -rotate-45 text-ink/40 transition-transform group-hover:translate-x-0.5 group-hover:text-teal" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap gap-2">
            {LINKS.map((l, i) => (
              <a
                key={l.label}
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex h-[38px] items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold transition-colors ${
                  i === 0 ? 'bg-ink text-paper hover:bg-ink/85' : 'tile text-ink/80 hover:bg-ink/[0.08] hover:text-ink'
                }`}
              >
                {l.label}
              </a>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
