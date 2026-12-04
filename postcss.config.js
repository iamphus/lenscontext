import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

/**
 * Converts rem -> px (16px base) so Shadow DOM UI never scales incorrectly
 * on host pages that override html { font-size } (e.g., 62.5% / 10px).
 */
const remToPxPlugin = () => ({
  postcssPlugin: 'postcss-rem-to-px-inline',
  Declaration(decl) {
    if (decl.value && decl.value.includes('rem')) {
      decl.value = decl.value.replace(/(-?\d*\.?\d+)rem\b/g, (_, num) => {
        const px = parseFloat(num) * 16;
        return `${Number.isInteger(px) ? px : Number(px.toFixed(3))}px`;
      });
    }
  },
});
remToPxPlugin.postcss = true;

export default {
  plugins: [tailwindcss(), autoprefixer(), remToPxPlugin()],
};
