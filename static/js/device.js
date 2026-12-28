// Whether the main pointer is a finger. Touchscreen laptops keep the mouse controls.
export const isTouch = matchMedia('(pointer: coarse)').matches;
document.documentElement.classList.toggle('touch', isTouch);
