package me.eyedcomun.eyedowner.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val EyedBg = Color(0xFF05060C)
val EyedSurface = Color(0xFF161622)
val EyedAccent = Color(0xFFA78BFA)
val EyedAccent2 = Color(0xFFC4B5FD)
val EyedOk = Color(0xFF30D158)
val EyedDanger = Color(0xFFFF453A)
val EyedMuted = Color(0x99EBEBF5)

private val scheme = darkColorScheme(
    primary = EyedAccent,
    onPrimary = Color.White,
    secondary = EyedAccent2,
    background = EyedBg,
    surface = EyedSurface,
    onBackground = Color(0xFFF5F5F7),
    onSurface = Color(0xFFF5F5F7),
    error = EyedDanger
)

@Composable
fun EyedOwnerTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = scheme,
        content = content
    )
}
