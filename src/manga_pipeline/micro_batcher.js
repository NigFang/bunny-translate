/**
 * Bunny Translate - Manga/Manhwa Micro-Batching & Seam Processor
 * 
 * Handles intelligent grouping of manhwa slices, seam overlap buffering,
 * and coordinate translation between AI normalized space [0..1000] and CSS display percentages.
 */

class MangaMicroBatcher {
  /**
   * @param {Object} options
   * @param {number} [options.batchSize=3] Number of image slices per concurrent API call
   * @param {number} [options.seamMarginPx=120] Overlap margin to capture cut bubbles
   */
  constructor(options = {}) {
    this.batchSize = options.batchSize || 3;
    this.seamMarginPx = options.seamMarginPx || 120;
  }

  /**
   * Partitions an array of chapter slices into micro-batches with seam buffers.
   * @param {Array<{id: string, index: number, width: number, height: number, path: string}>} slices
   * @returns {Array<{batchIndex: number, slices: Array<any>, hasOverlap: boolean}>}
   */
  createMicroBatches(slices) {
    const batches = [];
    for (let i = 0; i < slices.length; i += this.batchSize) {
      const sliceChunk = slices.slice(i, i + this.batchSize);
      batches.push({
        batchIndex: Math.floor(i / this.batchSize),
        slices: sliceChunk,
        hasOverlap: i + this.batchSize < slices.length
      });
    }
    return batches;
  }

  /**
   * Converts AI normalized bounding box [ymin, xmin, ymax, xmax] (0..1000)
   * into CSS absolute positioning percentages for the reader overlay.
   * @param {[number, number, number, number]} box2d [ymin, xmin, ymax, xmax]
   * @returns {{top: string, left: string, width: string, height: string}}
   */
  boxToCssPercent(box2d) {
    const [ymin, xmin, ymax, xmax] = box2d;
    const top = (ymin / 10).toFixed(2) + '%';
    const left = (xmin / 10).toFixed(2) + '%';
    const width = ((xmax - xmin) / 10).toFixed(2) + '%';
    const height = ((ymax - ymin) / 10).toFixed(2) + '%';
    return { top, left, width, height };
  }
}

module.exports = { MangaMicroBatcher };
