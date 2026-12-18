package me.eyedcomun.eyedowner

import android.app.Application
import me.eyedcomun.eyedowner.data.SessionStore

class EyedOwnerApp : Application() {
    lateinit var sessionStore: SessionStore
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        sessionStore = SessionStore(this)
    }

    companion object {
        lateinit var instance: EyedOwnerApp
            private set
    }
}
