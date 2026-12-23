'use client';
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { TypeAnimation } from 'react-type-animation';
import * as profileApi from '@/services/profileService';
import { useProfile, type Profile } from '@/hooks/useProfile';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { isSupportedProfileImageUrl } from '@/lib/profileImage';
import { useTranslation } from 'react-i18next';

const DEFAULT_HERO_IMAGE_URL =
  'https://firebasestorage.googleapis.com/v0/b/yudai-portfolio.appspot.com/o/profile_image2.jpg?alt=media&token=24f54f49-e8cc-4c70-a52a-0edb97e456f0';

// Shown until the profile loads; the profile's email wins once present.
const FALLBACK_CONTACT_EMAIL = 'uwyudai@gmail.com';

interface SliderProps {
  initialProfile?: Profile | null;
  initialResumeLink?: string;
}

const subscribeToHydration = () => () => {};

function useHydrated(): boolean {
  return useSyncExternalStore(subscribeToHydration, () => true, () => false);
}

const Slider = ({ initialProfile, initialResumeLink }: SliderProps) => {
  const [resumeLink, setResumeLink] = useState(initialResumeLink ?? '');
  const mounted = useHydrated();
  const { profile, loading: profileLoading } = useProfile(initialProfile);
  const prefersReducedMotion = usePrefersReducedMotion();
  const contactEmail = profile?.email || FALLBACK_CONTACT_EMAIL;
  const { t, i18n } = useTranslation();
  const heroImageUrl = isSupportedProfileImageUrl(profile?.profileImageUrl)
    ? profile.profileImageUrl
    : profileLoading
      ? null
      : DEFAULT_HERO_IMAGE_URL;
  const description = t('home.hero.description');
  const heroStats = [
    {
      value: t('home.hero.stats.experienceValue'),
      label: t('home.hero.stats.experience'),
    },
    {
      value: t('home.hero.stats.complianceValue'),
      label: t('home.hero.stats.compliance'),
    },
    {
      value: t('home.hero.stats.productValue'),
      label: t('home.hero.stats.product'),
    },
  ];

  useEffect(() => {
    if (initialResumeLink === undefined) {
      void profileApi.getResumeLink()
        .then(setResumeLink)
        .catch((error) => {
          console.error('[SliderAnimation] failed to fetch resume link:', error);
        });
    }
  }, [initialResumeLink]);

  return (
    <>
      {/*  Home Banner */}
      <section id="home" className="home-banner modern-hero">
        <div className="hb-top-fixed d-flex">
          <div className="hb-info">
            <a href={`mailto:${contactEmail}`}>
              {contactEmail}
            </a>
          </div>
          {/* <div className="hb-lang">
            <ul className="nav">
              <li className="active">
                <a href="#">EN</a>
              </li>
              <li>
                <a href="#">FR</a>
              </li>
            </ul>
          </div> */}
        </div>
        {/* End hp-top-fixed */}

        <div className="container">
          <div className="row full-screen align-items-center">
            <div className="col-lg-7">
              <div className="type-box modern-type-box">
                <span className="hero-badge" data-aos="fade-up">
                  {t('home.hero.badge')}
                </span>
                <h6 data-aos="fade-up">
                  {t('home.hero.greeting')}
                </h6>
                <h1
                  className="font-alt"
                  data-aos="fade-up"

                  data-aos-delay="100"
                >
                  {t('home.hero.name')}
                </h1>
                <div
                  data-aos="fade-up"

                  data-aos-delay="200"
                >
                  {mounted && !prefersReducedMotion ? (
                    <TypeAnimation
                      key={i18n.resolvedLanguage}
                      sequence={[
                        t('home.hero.roles.seniorSoftwareEngineer'),
                        2000,
                        t('home.hero.roles.fintechEngineer'),
                        2000,
                        t('home.hero.roles.infrastructureEngineer'),
                        2000,
                      ]}
                      wrapper="p"
                      speed={50}
                      className="loop-text lead"
                      // A finite run instead of Infinity: the typing loop
                      // mutates DOM text every ~50ms forever, which keeps
                      // layout/paint work running while the hero is on
                      // screen (it competes with scrolling). Two extra
                      // cycles read the same; then the last role stays.
                      repeat={2}
                    />
                  ) : (
                    <p className="loop-text lead">
                      {t('home.hero.roles.seniorSoftwareEngineer')}
                    </p>
                  )}
                </div>

                <p
                  className="desc"
                  data-aos="fade-up"

                  data-aos-delay="300"
                >
                  {description}
                </p>
                <div className="hero-stats" data-aos="fade-up" data-aos-delay="350">
                  {heroStats.map((stat) => (
                    <div className="hero-stat" key={stat.value}>
                      <strong>{stat.value}</strong>
                      <span>{stat.label}</span>
                    </div>
                  ))}
                </div>
                <div
                  className="hero-actions"
                  data-aos="fade-up"

                  data-aos-delay="400"
                >
                  <a
                    className="px-btn px-btn-theme"
                    href={resumeLink}
                    download
                    aria-label="Download resume"
                  >
                    {t('home.hero.cta.downloadCv')}
                  </a>
                  <Link className="px-btn px-btn-white" href="/projects" prefetch>
                    {t('home.hero.cta.viewProjects')}
                  </Link>
                  <Link className="px-btn px-btn-white" href="/blog" prefetch>
                    {t('home.hero.cta.readBlog')}
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
        {/* End Container*/}
        <div className="hb-me">
          {/*
           * Use next/image with `fill` so we get automatic responsive
           * srcset + WebP optimization for the LCP image. `priority`
           * makes it preloaded — this is the largest contentful paint
           * on the home page.
           */}
          {heroImageUrl && (
            <Image
              src={heroImageUrl}
              alt="Yudai Yaguchi"
              fill
              priority
              quality={95}
              sizes="(max-width: 767px) 86vw, (max-width: 991px) 480px, (max-width: 1117px) 380px, (max-width: 1647px) 34vw, 560px"
              style={{ objectFit: 'cover', objectPosition: 'center top' }}
            />
          )}
        </div>
      </section>

      {/* End Home Banner  */}
    </>
  );
};

export default Slider;
