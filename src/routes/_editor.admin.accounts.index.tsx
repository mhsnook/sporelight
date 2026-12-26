import { createFileRoute } from '@tanstack/react-router'
import { Accounts } from '../components/AdminSections.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/accounts/')({ component: Accounts, head: () => headTitle('Accounts') })
