import { createFileRoute } from '@tanstack/react-router'
import { redirectToMoved } from '../lib/moved-addresses.ts'

export const Route = createFileRoute('/editors/questions')({ beforeLoad: redirectToMoved })
