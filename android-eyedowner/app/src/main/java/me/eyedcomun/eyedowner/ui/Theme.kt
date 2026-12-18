package me.eyedcomun.eyedowner.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/** Paleta EyedOwner: carbón + cian, sin glow púrpura genérico. */
val EyedBg = Color(0xFF070B12)
val EyedBg2 = Color(0xFF0E1522)
val EyedSurface = Color(0xFF141C2B)
val EyedSurface2 = Color(0xFF1B2536)
val EyedLine = Color(0x22FFFFFF)
val EyedAccent = Color(0xFF3EE0C5)
val EyedAccent2 = Color(0xFF7CF0DD)
val EyedWarn = Color(0xFFFFB020)
val EyedOk = Color(0xFF3DDC97)
val EyedDanger = Color(0xFFFF5C5C)
val EyedMuted = Color(0x99B8C0D0)
val EyedText = Color(0xFFF3F6FA)

private val scheme = darkColorScheme(
    primary = EyedAccent,
    onPrimary = Color(0xFF04201A),
    secondary = EyedAccent2,
    background = EyedBg,
    surface = EyedSurface,
    onBackground = EyedText,
    onSurface = EyedText,
    error = EyedDanger
)

private val type = Typography(
    displayLarge = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Bold, fontSize = 34.sp, color = EyedText),
    headlineMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.SemiBold, fontSize = 24.sp, color = EyedText),
    titleLarge = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.SemiBold, fontSize = 20.sp, color = EyedText),
    titleMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Medium, fontSize = 16.sp, color = EyedText),
    bodyLarge = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Normal, fontSize = 15.sp, color = EyedText),
    bodyMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Normal, fontSize = 13.sp, color = EyedMuted),
    labelLarge = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = EyedText)
)

@Composable
fun EyedOwnerTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = scheme,
        typography = type,
        content = content
    )
}
