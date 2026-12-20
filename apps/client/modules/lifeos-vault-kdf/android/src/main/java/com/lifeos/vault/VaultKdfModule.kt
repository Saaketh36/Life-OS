package com.lifeos.vault

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.ByteBuffer
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

class VaultKdfModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LifeOSVaultKdf")

    // Expo AsyncFunction runs on the modules queue, outside the UI and JS threads.
    AsyncFunction("derive") { password: ByteArray, salt: ByteArray ->
      try {
        require(password.size in 1..256 && salt.size == 16)
        val decoded = Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(password))
        val chars = CharArray(decoded.remaining())
        try {
          decoded.get(chars)
          val spec = PBEKeySpec(chars, salt, 600_000, 256)
          try {
            SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
          } finally {
            spec.clearPassword()
          }
        } finally {
          chars.fill(0.toChar())
          decoded.clear()
          while (decoded.hasRemaining()) decoded.put(0.toChar())
        }
      } catch (_: Exception) {
        throw IllegalStateException("VAULT_KDF_FAILED")
      } finally {
        password.fill(0)
      }
    }
  }
}
