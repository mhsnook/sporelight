import { createFileRoute } from '@tanstack/react-router'
import { Questions } from '../components/AdminSections.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/questions')({ component: Questions, head: () => headTitle('Questions') })
