import { useState } from 'react'
import { motion } from 'framer-motion'
import { Sidebar } from '../components/Sidebar'
import { Topbar } from '../components/Topbar'
import { Overview } from './Overview'
import { ProcessPage } from './Process'
import { NetworkPage } from './Network'
import { ToolsPage, ToolsHub } from './Tools'
import { ShiftPage } from './Shift'
import { CleanPage } from './Clean'
import { ProfilePage } from './Profile'
import { SettingsPage } from './Settings'
import { AboutPage } from './About'

const titles: Record<string, string> = {
  dashboard: '总览',
  process: '进程监控',
  network: '网络监控',
  tools: '工具',
  'tools-system': '系统工具',
  'tools-shift': '排班表',
  clean: '清理',
  profile: '个人中心',
  settings: '设置',
  about: '关于',
}

export function Dashboard() {
  const [active, setActive] = useState('dashboard')

  return (
    <div className="flex h-full w-full">
      <Sidebar active={active} onSelect={setActive} />
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar title={titles[active] ?? 'PRTS'} onNavigate={setActive} />
        <main className="flex-1 overflow-auto p-6 grid-bg">
          <motion.div
            key={active}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-6"
          >
            {active === 'dashboard' && <Overview />}
            {active === 'process' && <ProcessPage />}
            {active === 'network' && <NetworkPage />}
            {active === 'tools' && <ToolsHub onSelect={setActive} />}
            {active === 'tools-system' && <ToolsPage onBack={() => setActive('tools')} />}
            {active === 'tools-shift' && <ShiftPage onBack={() => setActive('tools')} />}
            {active === 'clean' && <CleanPage />}
            {active === 'profile' && <ProfilePage />}
            {active === 'settings' && <SettingsPage />}
            {active === 'about' && <AboutPage />}
          </motion.div>
        </main>
      </div>
    </div>
  )
}
