package com.devsharkify.slipprinter

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private class BluetoothOffException : CodedException("BLUETOOTH_OFF", "Bluetooth is off.", null)
private class PrinterException(cause: Throwable) : CodedException("PRINTER_UNREACHABLE", "The printer did not answer.", cause)
private class SlipException : CodedException("BAD_SLIP", "The slip picture could not be read.", null)
private class NoPermissionException : CodedException("NO_PERMISSION", "Bluetooth is not allowed for this app.", null)

/** Prints pictures of voter slips on a paired Bluetooth receipt printer. */
@SuppressLint("MissingPermission") // The app asks before it calls; a refusal is caught below.
class SlipPrinterModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SlipPrinter")

    AsyncFunction("pairedDevices") {
      guarded {
        adapter().bondedDevices.map { device ->
          mapOf(
            "address" to device.address,
            "name" to (device.name ?: device.address),
            "isPrinter" to (device.bluetoothClass?.majorDeviceClass == BluetoothClass.Device.Major.IMAGING),
          )
        }
      }
    }

    // Printing takes a while, so it runs apart from the app's other phone functions.
    AsyncFunction("print") Coroutine { address: String, files: List<String> ->
      withContext(Dispatchers.IO) {
        printAll(address, files)
      }
    }
  }

  private fun printAll(address: String, files: List<String>) {
    guarded {
      val slips = files.map(::readSlip)
      val socket = adapter().getRemoteDevice(address).createRfcommSocketToServiceRecord(SERIAL_PORT)
      try {
        socket.connect()
        send(socket, slips)
      } catch (e: IOException) {
        throw PrinterException(e)
      } finally {
        runCatching { socket.close() }
      }
    }
  }

  private fun send(socket: BluetoothSocket, slips: List<List<ByteArray>>) {
    val out = socket.outputStream
    for (bands in slips) {
      out.write(EscPos.RESET)
      for (band in bands) {
        out.write(band)
        out.flush()
        // Without a pause a small printer drops lines from the middle of the slip.
        Thread.sleep(BAND_PAUSE_MS)
      }
      out.write(EscPos.FEED)
      out.flush()
    }
    // Closing at once would cut off what is still on its way.
    Thread.sleep(CLOSE_PAUSE_MS)
  }

  private fun readSlip(file: String): List<ByteArray> {
    val path = Uri.parse(file).path ?: throw SlipException()
    val picture = BitmapFactory.decodeFile(path) ?: throw SlipException()
    return try { EscPos.bands(picture) } finally { picture.recycle() }
  }

  private fun adapter(): BluetoothAdapter {
    val context = appContext.reactContext ?: throw BluetoothOffException()
    val adapter = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
    if (adapter == null || !adapter.isEnabled) throw BluetoothOffException()
    return adapter
  }

  private fun <T> guarded(work: () -> T): T = try { work() } catch (e: SecurityException) { throw NoPermissionException() }

  private companion object {
    /** The standard serial port service that receipt printers offer. */
    val SERIAL_PORT: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    const val BAND_PAUSE_MS = 120L
    const val CLOSE_PAUSE_MS = 800L
  }
}
