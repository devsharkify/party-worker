package com.devsharkify.slipprinter

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import java.io.ByteArrayOutputStream

/** Pictures for small receipt printers (ESC/POS). Printed as a picture because these printers have no Telugu letters. */
internal object EscPos {
  /** Dots across a 58 mm roll. Wider printers print it at the left. */
  private const val PAPER_DOTS = 384
  /** Small printers hold only a little picture at a time. */
  const val BAND_ROWS = 64
  private const val DARK_BELOW = 150

  val RESET = byteArrayOf(0x1B, 0x40)
  /** Past the tear-off edge. */
  val FEED = byteArrayOf(0x1B, 0x64, 0x04)

  fun bands(source: Bitmap): List<ByteArray> {
    val height = maxOf(1, source.height * PAPER_DOTS / source.width)
    val page = Bitmap.createBitmap(PAPER_DOTS, height, Bitmap.Config.ARGB_8888)
    try {
      Canvas(page).apply {
        drawColor(Color.WHITE)
        drawBitmap(source, null, Rect(0, 0, PAPER_DOTS, height), Paint(Paint.FILTER_BITMAP_FLAG))
      }
      return (0 until height step BAND_ROWS).map { top -> band(page, top, minOf(BAND_ROWS, height - top)) }
    } finally {
      page.recycle()
    }
  }

  private fun band(page: Bitmap, top: Int, rows: Int): ByteArray {
    val bytesPerRow = PAPER_DOTS / 8
    val pixels = IntArray(PAPER_DOTS * rows)
    page.getPixels(pixels, 0, PAPER_DOTS, 0, top, PAPER_DOTS, rows)
    val dots = ByteArray(bytesPerRow * rows)
    for (i in pixels.indices) {
      val c = pixels[i]
      val light = (Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000
      if (light < DARK_BELOW) dots[i / 8] = (dots[i / 8].toInt() or (0x80 shr (i % 8))).toByte()
    }
    return ByteArrayOutputStream(dots.size + 8).apply {
      // GS v 0: print a picture of this many bytes across and rows down.
      write(byteArrayOf(0x1D, 0x76, 0x30, 0x00, bytesPerRow.toByte(), 0x00, rows.toByte(), 0x00))
      write(dots)
    }.toByteArray()
  }
}
