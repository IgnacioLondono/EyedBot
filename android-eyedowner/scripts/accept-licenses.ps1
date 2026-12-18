$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot'
$env:ANDROID_HOME = 'C:\Users\ignac\eyedbot-work\android-sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\cmdline-tools\latest\bin;$env:Path"

$yes = ("y`n" * 200)
$yes | & sdkmanager --sdk_root=$env:ANDROID_HOME --licenses | Out-Host
& sdkmanager --sdk_root=$env:ANDROID_HOME "platforms;android-35" "build-tools;35.0.0" "platform-tools"
Write-Output "SDK ready"
Get-ChildItem "$env:ANDROID_HOME\platforms"
Get-ChildItem "$env:ANDROID_HOME\build-tools"
