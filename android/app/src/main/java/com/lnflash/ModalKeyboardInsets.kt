package com.lnflash

import android.view.View
import android.view.Window
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.facebook.react.interfaces.ExtraWindowEventListener

/**
 * Keeps React Native's modals above the keyboard.
 *
 * A modal is a window of its own. Since the app draws edge to edge, that window is full height
 * and Android no longer shrinks it when the keyboard opens, so the keyboard would cover the
 * modal's fields and buttons. This shrinks the modal's content by the keyboard's height instead.
 *
 * The part under the navigation bar is left out: the JS side already pads for the bars (see
 * app/hooks/use-modal-insets.ts), and that padding sits behind the open keyboard.
 */
object ModalKeyboardInsets : ExtraWindowEventListener {

  override fun onExtraWindowCreate(window: Window) {
    val content = window.findViewById<View>(android.R.id.content) ?: return
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars()).bottom
      view.updatePadding(bottom = maxOf(0, keyboard - bars))
      insets
    }
    ViewCompat.requestApplyInsets(content)
  }

  override fun onExtraWindowDestroy(window: Window) = Unit
}
