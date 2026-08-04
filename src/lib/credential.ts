// 凭据安全存储封装
// 密码存进系统凭据保险库（Windows 凭据管理器 / macOS Keychain / Linux 密钥环），
// 绝不明文写进 localStorage。底层用 tauri-plugin-keyring-api（Huakun Shen 版），
// 其 API 为三参数：setPassword(service, user, password) / getPassword(service, user) /
// deletePassword(service, user)，无需先 initialize。
import { setPassword, getPassword, deletePassword } from 'tauri-plugin-keyring-api'

// 本应用的凭据服务名（Windows 凭据管理器里以此归类条目）
const SERVICE = 'com.prts.app'

/** 保存某用户的密码到系统凭据保险库 */
export async function savePassword(username: string, password: string): Promise<void> {
  try {
    await setPassword(SERVICE, username, password)
  } catch (e) {
    console.warn('[credential] savePassword failed', e)
  }
}

/** 读取某用户的密码；不存在或失败均返回 null */
export async function loadPassword(username: string): Promise<string | null> {
  try {
    const p = await getPassword(SERVICE, username)
    return p ?? null
  } catch {
    return null
  }
}

/** 删除某用户的已存密码 */
export async function clearPassword(username: string): Promise<void> {
  try {
    await deletePassword(SERVICE, username)
  } catch {
    /* 不存在或失败都忽略 */
  }
}
