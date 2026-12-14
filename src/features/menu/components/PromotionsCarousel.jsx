import { useEffect, useId, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useLanguage } from '@shared/contexts/LanguageContext';

const motionQuery = '(prefers-reduced-motion: reduce)';
const advance = (track, direction, behavior, cycle = false) => {
  const end = track.scrollWidth - track.clientWidth;
  if (end <= 0) return;

  const start = track.firstElementChild.offsetLeft;
  const stops = Array.from(track.children, (card) => Math.min(card.offsetLeft - start, end));
  const offset = track.scrollLeft;
  const left = direction > 0
    ? stops.find((stop) => stop > offset + 1) ?? (cycle ? 0 : end)
    : stops.findLast((stop) => stop < offset - 1) ?? 0;
  track.scrollTo({ left, behavior });
};

const PromotionsCarousel = ({ cards }) => {
  const { t } = useLanguage();
  const trackId = useId();
  const trackRef = useRef(null);
  const mouseOver = useRef(false);
  const [isPaused, setIsPaused] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia(motionQuery).matches);

  useEffect(() => {
    const preference = window.matchMedia(motionQuery);
    const onChange = (event) => setReducedMotion(event.matches);
    preference.addEventListener('change', onChange);
    return () => preference.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const resize = new ResizeObserver(() => setHasOverflow(track.scrollWidth > track.clientWidth));
    resize.observe(track);
    for (const card of track.children) resize.observe(card);
    return () => resize.disconnect();
  }, [cards]);

  useEffect(() => {
    if (!hasOverflow || isPaused || reducedMotion) return;
    const timer = setInterval(() => {
      const track = trackRef.current;
      if (track && !mouseOver.current && !track.matches(':focus')) {
        advance(track, 1, 'smooth', true);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [hasOverflow, isPaused, reducedMotion]);

  const handleKeyDown = (event) => {
    if (!hasOverflow || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const track = event.currentTarget;
    const behavior = reducedMotion ? 'instant' : 'smooth';
    if (event.key === 'Home' || event.key === 'End') {
      track.scrollTo({ left: event.key === 'Home' ? 0 : track.scrollWidth - track.clientWidth, behavior });
    } else {
      advance(track, event.key === 'ArrowRight' ? 1 : -1, behavior);
    }
  };

  if (!cards || cards.length === 0) {
    return null;
  }

  return (
    <section
      aria-label={t('home.carouselLabel')}
      className="relative w-full py-16 md:py-20 lg:py-24 bg-gradient-to-r from-gray-50 via-white to-gray-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900"
    >
      {hasOverflow && !reducedMotion && (
        <div className="max-w-7xl mx-auto mb-2 px-4 text-right">
          <button
            type="button"
            aria-controls={trackId}
            className="px-3 py-2 text-sm font-semibold underline rounded text-pepper-charcoal dark:text-white"
            onClick={() => setIsPaused((paused) => !paused)}
          >
            {t(isPaused ? 'home.carouselResume' : 'home.carouselPause')}
          </button>
        </div>
      )}
      <ul
        id={trackId}
        ref={trackRef}
        aria-label={t('home.carouselLabel')}
        tabIndex={hasOverflow ? 0 : undefined}
        className="relative flex gap-6 px-4 py-2 mx-auto max-w-7xl overflow-x-auto snap-x snap-mandatory scroll-px-4 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pepper-orange"
        onKeyDown={handleKeyDown}
        onPointerEnter={(event) => { mouseOver.current = event.pointerType === 'mouse'; }}
        onPointerLeave={() => { mouseOver.current = false; }}
        onPointerDown={(event) => { if (event.pointerType === 'touch') setIsPaused(true); }}
      >
        {cards.map((card) => (
          <li
            key={card.id}
            className="flex-shrink-0 w-72 max-w-full snap-start rounded-3xl md:w-80 lg:w-96 overflow-hidden first:ml-auto last:mr-auto"
            style={{
              backgroundColor: card.background_color || '#FF6B35',
            }}
          >
            <div className="flex flex-col items-center justify-center h-full p-8 text-center transition-shadow shadow-lg md:p-10 lg:p-12 hover:shadow-xl">
              {/* Emoji */}
              <div className="mb-6 text-7xl md:text-8xl">{card.emoji}</div>

              {/* Text */}
              <p className="text-xl font-bold leading-tight text-white md:text-2xl lg:text-3xl">
                {card.text}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

PromotionsCarousel.propTypes = {
  cards: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.number.isRequired,
      text: PropTypes.string.isRequired,
      emoji: PropTypes.string.isRequired,
      background_color: PropTypes.string,
      order: PropTypes.number,
    })
  ).isRequired,
};

export default PromotionsCarousel;
