import { supabase, createIsolatedAuthClient } from './supabase'
import { isAdmin } from '../utils/permissions'
import { DEFAULT_TENANT_ID, getActiveTenantSync } from './tenantService'

/**
 * List users belonging strictly to the active tenant (client).
 * Cross-tenant listing is restricted exclusively to the SuperAdmin Multi-Tenant portal.
 * @returns {Promise<{data: Array, error: any}>} List of users or error
 */
export const listUsers = async () => {
    try {
        // Check admin permission
        const admin = await isAdmin()
        if (!admin) {
            return { data: null, error: { message: 'Acesso negado. Apenas administradores podem listar usuários.' } }
        }

        const activeTenantId = getActiveTenantSync()?.id || DEFAULT_TENANT_ID

        // Consulta direta na tabela profiles filtrando estritamente pelo tenant_id do cliente ativo
        const { data, error } = await supabase
            .from('profiles')
            .select(`
                id,
                full_name,
                matricula,
                role,
                cargo,
                is_active,
                created_at,
                updated_at,
                email,
                tenant_id
            `)
            .eq('tenant_id', activeTenantId)
            .order('created_at', { ascending: false })

        if (error) throw error

        return { data: data || [], error: null }
    } catch (error) {
        console.error('Error listing users:', error)
        return { data: null, error }
    }
}

/**
 * Create a new user in the system
 * @param {Object} userData - User data
 * @param {string} userData.email - User email
 * @param {string} userData.password - User password
 * @param {string} userData.full_name - User full name
 * @param {string} userData.role - User role (Admin/Operador/Visualizador)
 * @param {string} [userData.matricula] - User matricula (optional)
 * @returns {Promise<{data: any, error: any}>} Created user or error
 */
export const createUser = async (userData) => {
    try {
        // Check admin permission
        const admin = await isAdmin()
        if (!admin) {
            return { data: null, error: { message: 'Acesso negado. Apenas administradores podem criar usuários.' } }
        }

        const { email, password, full_name, role, matricula, cargo, tenant_id, is_super_admin } = userData

        // Validate required fields
        if (!email || !password || !full_name || !role) {
            return { data: null, error: { message: 'Email, senha, nome e perfil são obrigatórios.' } }
        }

        // Get current user (Admin / SuperAdmin) before signUp
        const { data: { user: currentUser } } = await supabase.auth.getUser()
        let resolvedTenantId = tenant_id || null
        if (!resolvedTenantId && currentUser?.id) {
            const { data: myProfile } = await supabase
                .from('profiles')
                .select('tenant_id')
                .eq('id', currentUser.id)
                .single()
            resolvedTenantId = myProfile?.tenant_id || DEFAULT_TENANT_ID
        }
        if (!resolvedTenantId) resolvedTenantId = DEFAULT_TENANT_ID

        // Create auth user usando client isolado para NÃO derrubar a sessão do Admin/SuperAdmin
        const isolatedClient = createIsolatedAuthClient()
        const { data: authData, error: authError } = await isolatedClient.auth.signUp({
            email,
            password,
            options: {
                data: {
                    full_name,
                    role,
                    tenant_id: resolvedTenantId,
                }
            }
        })

        if (authError) throw authError

        if (!authData.user) {
            throw new Error('Falha ao criar usuário')
        }

        // Aguarda um momento para o trigger do Supabase criar o profile primeiro
        await new Promise(resolve => setTimeout(resolve, 800))

        // Força o upsert com onConflict para sobrescrever qualquer valor padrão criado pelo trigger
        const profilePayload = {
            id: authData.user.id,
            full_name,
            email,
            matricula: matricula || null,
            cargo: cargo || null,
            role,
            tenant_id: resolvedTenantId,
            is_super_admin: Boolean(is_super_admin),
            permissions: userData.permissions || null,
            is_active: true,
            created_by: currentUser?.id,
            updated_at: new Date().toISOString()
        }

        const { error: upsertError } = await supabase
            .from('profiles')
            .upsert(profilePayload, { onConflict: 'id' })

        if (upsertError) throw upsertError

        // UPDATE explícito para garantir role e tenant_id corretos (caso trigger tenha sobrescrito)
        const { data: profileData, error: profileError } = await supabase
            .from('profiles')
            .update({
                role,
                full_name,
                email,
                matricula: matricula || null,
                cargo: cargo || null,
                tenant_id: resolvedTenantId,
                is_super_admin: Boolean(is_super_admin),
                permissions: userData.permissions || null,
                is_active: true,
                updated_at: new Date().toISOString()
            })
            .eq('id', authData.user.id)
            .select()
            .single()

        if (profileError) throw profileError

        return { data: { ...profileData, email }, error: null }
    } catch (error) {
        console.error('Error creating user:', error)
        return { data: null, error }
    }
}

/**
 * Update an existing user
 * @param {string} userId - User ID to update
 * @param {Object} updates - Fields to update
 * @returns {Promise<{data: any, error: any}>} Updated user or error
 */
export const updateUser = async (userId, updates) => {
    try {
        // Check admin permission
        const admin = await isAdmin()
        if (!admin) {
            return { data: null, error: { message: 'Acesso negado. Apenas administradores podem editar usuários.' } }
        }

        // Don't allow updating id or created_by
        const { id, created_by, ...safeUpdates } = updates

        const { data, error } = await supabase
            .from('profiles')
            .update({
                ...safeUpdates,
                updated_at: new Date().toISOString()
            })
            .eq('id', userId)
            .select()
            .single()

        if (error) throw error

        return { data, error: null }
    } catch (error) {
        console.error('Error updating user:', error)
        return { data: null, error }
    }
}

/**
 * Deactivate a user (soft delete)
 * @param {string} userId - User ID to deactivate
 * @returns {Promise<{data: any, error: any}>} Result or error
 */
export const deactivateUser = async (userId) => {
    try {
        // Check admin permission
        const admin = await isAdmin()
        if (!admin) {
            return { data: null, error: { message: 'Acesso negado. Apenas administradores podem desativar usuários.' } }
        }

        // Don't allow deactivating yourself
        const { data: { user: currentUser } } = await supabase.auth.getUser()
        if (currentUser?.id === userId) {
            return { data: null, error: { message: 'Você não pode desativar sua própria conta.' } }
        }

        const { data, error } = await supabase
            .from('profiles')
            .update({
                is_active: false,
                updated_at: new Date().toISOString()
            })
            .eq('id', userId)
            .select()
            .single()

        if (error) throw error

        return { data, error: null }
    } catch (error) {
        console.error('Error deactivating user:', error)
        return { data: null, error }
    }
}

/**
 * Reactivate a user
 * @param {string} userId - User ID to reactivate
 * @returns {Promise<{data: any, error: any}>} Result or error
 */
export const reactivateUser = async (userId) => {
    try {
        // Check admin permission
        const admin = await isAdmin()
        if (!admin) {
            return { data: null, error: { message: 'Acesso negado. Apenas administradores podem reativar usuários.' } }
        }

        const { data, error } = await supabase
            .from('profiles')
            .update({
                is_active: true,
                updated_at: new Date().toISOString()
            })
            .eq('id', userId)
            .select()
            .single()

        if (error) throw error

        return { data, error: null }
    } catch (error) {
        console.error('Error reactivating user:', error)
        return { data: null, error }
    }
}

/**
 * Update user password (admin only)
 * @param {string} userId - User ID
 * @param {string} newPassword - New password
 * @returns {Promise<{data: any, error: any}>} Result or error
 */
export const updateUserPassword = async (userId, newPassword) => {
    try {
        // Check admin permission
        const admin = await isAdmin()
        if (!admin) {
            return { data: null, error: { message: 'Acesso negado. Apenas administradores podem alterar senhas.' } }
        }

        const { data, error } = await supabase.auth.admin.updateUserById(
            userId,
            { password: newPassword }
        )

        if (error) throw error

        return { data, error: null }
    } catch (error) {
        console.error('Error updating password:', error)
        return { data: null, error: { message: 'A chave atual não tem permissão para usar auth.admin. Essa operação exige backend.' } }
    }
}
