export async function installedBuild(): Promise<boolean> {
  try { return await window.RainmeterAPI?.ReadString('UpdateHelper', '0') === '1' }
  catch { return false }
}

export async function launchUpdate(version: string): Promise<void> {
  const api = window.RainmeterAPI
  if (!api || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version) || !await installedBuild())
    throw new Error('Unsupported update target')
  // Only a numeric version crosses the bridge. Never forward a release URL or notes.
  await api.Bang(`["#@#WeatherUpdate.exe" "${version}"]`)
}
