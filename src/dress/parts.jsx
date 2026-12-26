// THE DRESS KIT'S PARTS as React components. Each draws inline SVG and CSS
// from the pure builders in kit.js (markup made only from the kit's own
// constants, never from text a person or a model wrote). They are placed by
// <Dress>: the lights in its fixed layer, the rest into the furniture hooks.
/* eslint-disable react/no-danger */
import { useMemo } from 'react';
import { lightsMarkup, garlandMarkup, topperMarkup, trimMarkup, backdropMarkup, DEFS } from './kit.js';

const html = (__html) => ({ __html });

// The gradients every part references, mounted once.
export function DressDefs() {
  return <svg className="nvd-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs dangerouslySetInnerHTML={html(DEFS)} /></svg>;
}

// Lights across the top, with the string's own ornament at the dip.
export function Lights({ look }) {
  return <div className="nvd-lights" dangerouslySetInnerHTML={useMemo(() => html(lightsMarkup(look)), [look])} />;
}

// The backdrop's drawing (its host is the .nvd-sky element inside the house sky).
export function Backdrop({ look }) {
  return <div className="nvd-skyart" style={{ position: 'absolute', inset: 0 }} dangerouslySetInnerHTML={useMemo(() => html(backdropMarkup(look)), [look])} />;
}

// The topper round Nova's button.
export function Topper({ look }) {
  return <div style={{ position: 'absolute', inset: 0 }} dangerouslySetInnerHTML={useMemo(() => html(topperMarkup(look)), [look])} />;
}

// The garland on the tab bar.
export function Garland({ look }) {
  return <div style={{ position: 'absolute', inset: 0 }} dangerouslySetInnerHTML={useMemo(() => html(garlandMarkup(look)), [look])} />;
}

// A card's trim: the rim and glow, and a bow (the day's card) or a corner piece.
export function CardTrim({ look, day, index }) {
  return <span className="nvd-cardhost" dangerouslySetInnerHTML={useMemo(() => html(trimMarkup(look, day ? 'day' : 'corner', index)), [look, day, index])} />;
}

// The headline treatment: his own words again, in the day's leaf. Text only.
export function HeadlineLeaf({ text }) {
  return text;
}
