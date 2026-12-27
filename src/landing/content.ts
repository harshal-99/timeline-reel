// Words and data for the landing page, shared by the page, the 3D scene and the search metadata.
import type { Mode } from '../timeline/geo';

export const SITE = {
  name: 'Timeline Reel',
  title: 'Timeline Reel: turn your Google Maps Timeline into a travel video',
  description: 'Make a video of every trip you took from your Google Maps Timeline export. It runs in your browser, so your location history is never uploaded.',
};

// the made-up traveller from src/sample.ts
export type Stop = 'lisbon' | 'porto' | 'evora' | 'madrid' | 'barcelona' | 'lagos' | 'seville';
export const STOPS: Record<Stop, { name: string; lon: number; lat: number }> = {
  lisbon: { name: 'Lisbon', lon: -9.139, lat: 38.722 }, porto: { name: 'Porto', lon: -8.611, lat: 41.15 }, evora: { name: 'Évora', lon: -7.91, lat: 38.571 },
  madrid: { name: 'Madrid', lon: -3.704, lat: 40.417 }, barcelona: { name: 'Barcelona', lon: 2.169, lat: 41.387 }, lagos: { name: 'Lagos', lon: -8.676, lat: 37.102 }, seville: { name: 'Seville', lon: -5.995, lat: 37.389 },
};
export const TRIPS: { route: string; dates: string; legs: [Stop, Stop, Mode][] }[] = [
  { route: 'Porto and back', dates: '20–22 Feb', legs: [['lisbon', 'porto', 'train'], ['porto', 'lisbon', 'train']] },
  { route: 'A day in Évora', dates: '11 Apr', legs: [['lisbon', 'evora', 'car'], ['evora', 'lisbon', 'car']] },
  { route: 'Madrid and Barcelona', dates: '5–12 Jun', legs: [['lisbon', 'madrid', 'flight'], ['madrid', 'barcelona', 'train'], ['barcelona', 'lisbon', 'flight']] },
  { route: 'Lagos and Seville', dates: '14–19 Aug', legs: [['lisbon', 'lagos', 'car'], ['lagos', 'seville', 'bus'], ['seville', 'lisbon', 'bus']] },
];

export const EXPORT_STEPS = {
  iphone: ['Open Google Maps and tap your profile picture.', 'Go to Settings, then Location & Privacy.', 'Tap Export Timeline data, then Save to Files. It’s called location-history.json.'],
  android: ['Open your phone’s Settings, then Location.', 'Tap Location services, then Timeline.', 'Tap Export Timeline data, then Continue, and save Timeline.json.'],
};

export const PRIVACY = [
  { title: 'Your timeline is never uploaded', text: 'This page opens your file on your own device and makes the video there too. There is no account, no cookies, and no server that receives your timeline.' },
  { title: 'Nothing is kept', text: 'Close the tab and your timeline is gone from the page. Only map images may stay in your browser’s cache.' },
  { title: 'Your address is never shown', text: 'Stops are drawn at the centre of the nearest town. You can also hide any place, and it disappears from the whole video.' },
  { title: 'What does go online', text: 'To draw the ground, the page downloads satellite images from EOX, a map provider. Their server can see which areas were requested, but not your file, your dates or your route.' },
  { title: 'What we count', text: 'We count visits and how many videos are started, finished or fail, using GoatCounter. It also notes your country, language, browser, system, screen size and the site you came from. Your file, places and dates are never sent.' },
];

export const FAQ = [
  { q: 'Is my location history uploaded anywhere?', a: 'No. Your Timeline file is read and turned into a video inside your browser. The page downloads satellite imagery for the areas in your video, and counts visits and videos made without recording anything from your file.' },
  { q: 'Which Timeline files work?', a: 'The file exported from an iPhone (location-history.json) or Android phone (Timeline.json), and the older Semantic Location History files from Google Takeout.' },
  { q: 'What if it gets a trip wrong?', a: 'You can edit every trip before making the video. Change the places, dates and transport, add or remove stops, or add a trip your phone missed.' },
  { q: 'What do I get at the end?', a: 'An upright 1080 by 1920 MP4 at 60 frames a second, with or without music. That is the shape Instagram Reels, YouTube Shorts and TikTok use.' },
  { q: 'Which browsers can make the video?', a: 'Up-to-date versions of Chrome, Edge and Safari. A recent computer takes about as long as the video lasts; older devices take longer.' },
];
