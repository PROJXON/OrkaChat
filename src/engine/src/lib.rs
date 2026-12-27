use argon2::{Algorithm, Argon2, Params, Version};
use js_sys::Uint8Array;
use openmls::prelude::{
    BasicCredential, CommitMessageBundle, Credential, CredentialWithKey, GroupId, KeyPackage,
    KeyPackageIn, MlsGroup, MlsGroupJoinConfig, MlsMessageBodyIn, MlsMessageIn, MlsMessageOut,
    ProcessedMessageContent, ProtocolVersion, StagedWelcome,
};
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::OpenMlsRustCrypto;
use openmls_traits::{
    crypto::OpenMlsCrypto,
    signatures::Signer,
    types::{Ciphersuite, SignatureScheme},
    OpenMlsProvider,
};
use tls_codec::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

const SUITE: Ciphersuite = Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;
const SCHEME: SignatureScheme = SignatureScheme::ED25519;
const KEY_LABEL: &str = "orkachat message key";
const KEY_BYTES: usize = 32;
const STRETCH_KIB: u32 = 64 * 1024;
const STRETCH_PASSES: u32 = 3;

#[wasm_bindgen]
pub struct Member {
    identity: String,
    public_key: Vec<u8>,
}

#[wasm_bindgen]
impl Member {
    #[wasm_bindgen(getter)]
    pub fn identity(&self) -> String {
        self.identity.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn public_key(&self) -> Vec<u8> {
        self.public_key.clone()
    }
}

#[wasm_bindgen]
pub struct Commit {
    commit: Vec<u8>,
    welcome: Option<Vec<u8>>,
    group_info: Vec<u8>,
}

#[wasm_bindgen]
impl Commit {
    #[wasm_bindgen(getter)]
    pub fn commit(&self) -> Vec<u8> {
        self.commit.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn welcome(&self) -> Option<Vec<u8>> {
        self.welcome.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn group_info(&self) -> Vec<u8> {
        self.group_info.clone()
    }
}

#[wasm_bindgen]
pub struct Engine {
    provider: OpenMlsRustCrypto,
    signer: SignatureKeyPair,
    credential: CredentialWithKey,
}

fn identity_of(credential: &Credential) -> Result<String, JsError> {
    let basic = BasicCredential::try_from(credential.clone())?;
    Ok(String::from_utf8(basic.identity().to_vec())?)
}

fn read_message(mut bytes: &[u8]) -> Result<MlsMessageIn, JsError> {
    Ok(MlsMessageIn::tls_deserialize(&mut bytes)?)
}

fn write_message(message: &MlsMessageOut) -> Result<Vec<u8>, JsError> {
    Ok(message.tls_serialize_detached()?)
}

fn join_config() -> MlsGroupJoinConfig {
    MlsGroupJoinConfig::builder()
        .use_ratchet_tree_extension(true)
        .build()
}

fn to_commit(bundle: CommitMessageBundle) -> Result<Commit, JsError> {
    let (commit, welcome, group_info) = bundle.into_messages();
    let group_info = group_info.ok_or_else(|| JsError::new("the commit has no group info"))?;
    Ok(Commit {
        commit: write_message(&commit)?,
        welcome: welcome.as_ref().map(write_message).transpose()?,
        group_info: write_message(&group_info)?,
    })
}

fn take<'a>(state: &mut &'a [u8]) -> Result<&'a [u8], JsError> {
    let damaged = || JsError::new("the saved state is damaged");
    let (size, rest) = state.split_at_checked(4).ok_or_else(damaged)?;
    let size = u32::from_be_bytes([size[0], size[1], size[2], size[3]]) as usize;
    let (value, rest) = rest.split_at_checked(size).ok_or_else(damaged)?;
    *state = rest;
    Ok(value)
}

impl Engine {
    fn with(provider: OpenMlsRustCrypto, signer: SignatureKeyPair, identity: &str) -> Engine {
        let credential = CredentialWithKey {
            credential: BasicCredential::new(identity.as_bytes().to_vec()).into(),
            signature_key: signer.public().into(),
        };
        Engine {
            provider,
            signer,
            credential,
        }
    }

    fn find(&self, id: &str) -> Result<Option<MlsGroup>, JsError> {
        Ok(MlsGroup::load(
            self.provider.storage(),
            &GroupId::from_slice(id.as_bytes()),
        )?)
    }

    fn group(&self, id: &str) -> Result<MlsGroup, JsError> {
        self.find(id)?
            .ok_or_else(|| JsError::new("this device has no such group"))
    }

    fn package(&self, mut bytes: &[u8]) -> Result<KeyPackage, JsError> {
        Ok(KeyPackageIn::tls_deserialize(&mut bytes)?
            .validate(self.provider.crypto(), ProtocolVersion::Mls10)?)
    }

    fn expect_id(&self, mut group: MlsGroup, id: &str) -> Result<(), JsError> {
        if group.group_id().as_slice() == id.as_bytes() {
            return Ok(());
        }
        group.delete(self.provider.storage())?;
        Err(JsError::new("the group belongs to another conversation"))
    }
}

#[wasm_bindgen]
impl Engine {
    pub fn create(identity: &str) -> Result<Engine, JsError> {
        let provider = OpenMlsRustCrypto::default();
        let signer = SignatureKeyPair::new(SCHEME)?;
        signer.store(provider.storage())?;
        Ok(Engine::with(provider, signer, identity))
    }

    pub fn restore(identity: &str, public_key: &[u8], state: &[u8]) -> Result<Engine, JsError> {
        let provider = OpenMlsRustCrypto::default();
        {
            let mut values = provider.storage().values.write().unwrap();
            let mut rest = state;
            while !rest.is_empty() {
                let key = take(&mut rest)?.to_vec();
                let value = take(&mut rest)?.to_vec();
                values.insert(key, value);
            }
        }
        let signer = SignatureKeyPair::read(provider.storage(), public_key, SCHEME)
            .ok_or_else(|| JsError::new("the saved state has no device key"))?;
        Ok(Engine::with(provider, signer, identity))
    }

    pub fn state(&self) -> Vec<u8> {
        let values = self.provider.storage().values.read().unwrap();
        let mut out = Vec::new();
        for (key, value) in values.iter() {
            for part in [key, value] {
                out.extend_from_slice(&(part.len() as u32).to_be_bytes());
                out.extend_from_slice(part);
            }
        }
        out
    }

    pub fn public_key(&self) -> Vec<u8> {
        self.signer.to_public_vec()
    }

    pub fn sign(&self, data: &[u8]) -> Result<Vec<u8>, JsError> {
        self.signer
            .sign(data)
            .map_err(|_| JsError::new("signing failed"))
    }

    pub fn key_package(&self, last_resort: bool) -> Result<Vec<u8>, JsError> {
        let mut builder = KeyPackage::builder();
        if last_resort {
            builder = builder.mark_as_last_resort();
        }
        let bundle = builder.build(SUITE, &self.provider, &self.signer, self.credential.clone())?;
        Ok(bundle.key_package().tls_serialize_detached()?)
    }

    pub fn package_owner(&self, package: &[u8]) -> Result<Member, JsError> {
        let package = self.package(package)?;
        let leaf = package.leaf_node();
        Ok(Member {
            identity: identity_of(leaf.credential())?,
            public_key: leaf.signature_key().as_slice().to_vec(),
        })
    }

    pub fn create_group(&self, id: &str) -> Result<(), JsError> {
        MlsGroup::builder()
            .ciphersuite(SUITE)
            .with_group_id(GroupId::from_slice(id.as_bytes()))
            .use_ratchet_tree_extension(true)
            .build(&self.provider, &self.signer, self.credential.clone())?;
        Ok(())
    }

    pub fn drop_group(&self, id: &str) -> Result<(), JsError> {
        if let Some(mut group) = self.find(id)? {
            group.delete(self.provider.storage())?;
        }
        Ok(())
    }

    pub fn commit(
        &self,
        id: &str,
        add: Vec<Uint8Array>,
        remove: Vec<String>,
    ) -> Result<Commit, JsError> {
        let mut group = self.group(id)?;
        let mut packages = Vec::with_capacity(add.len());
        for bytes in add {
            packages.push(self.package(&bytes.to_vec())?);
        }
        let mut leaving = Vec::new();
        for member in group.members() {
            if remove.contains(&identity_of(&member.credential)?) {
                leaving.push(member.index);
            }
        }
        let bundle = group
            .commit_builder()
            .propose_adds(packages)
            .propose_removals(leaving)
            .force_self_update(true)
            .load_psks(self.provider.storage())?
            .use_ratchet_tree_extension(true)
            .build(
                self.provider.rand(),
                self.provider.crypto(),
                &self.signer,
                |_| true,
            )?
            .stage_commit(&self.provider)?;
        to_commit(bundle)
    }

    pub fn external_join(&self, id: &str, group_info: &[u8]) -> Result<Commit, JsError> {
        let MlsMessageBodyIn::GroupInfo(info) = read_message(group_info)?.extract() else {
            return Err(JsError::new("not a group info message"));
        };
        let (group, bundle) = MlsGroup::external_commit_builder()
            .with_config(join_config())
            .skip_lifetime_validation()
            .build_group(&self.provider, info, self.credential.clone())?
            .load_psks(self.provider.storage())?
            .use_ratchet_tree_extension(true)
            .build(
                self.provider.rand(),
                self.provider.crypto(),
                &self.signer,
                |_| true,
            )?
            .finalize(&self.provider)?;
        self.expect_id(group, id)?;
        to_commit(bundle)
    }

    pub fn join(&self, id: &str, welcome: &[u8]) -> Result<(), JsError> {
        let MlsMessageBodyIn::Welcome(welcome) = read_message(welcome)?.extract() else {
            return Err(JsError::new("not a welcome message"));
        };
        let group = StagedWelcome::build_from_welcome(&self.provider, &join_config(), welcome)?
            .replace_old_group()
            .skip_lifetime_validation()
            .build()?
            .into_group(&self.provider)?;
        self.expect_id(group, id)
    }

    pub fn merge(&self, id: &str) -> Result<(), JsError> {
        Ok(self.group(id)?.merge_pending_commit(&self.provider)?)
    }

    pub fn clear(&self, id: &str) -> Result<(), JsError> {
        Ok(self
            .group(id)?
            .clear_pending_commit(self.provider.storage())?)
    }

    pub fn apply(&self, id: &str, commit: &[u8]) -> Result<bool, JsError> {
        let mut group = self.group(id)?;
        let message = read_message(commit)?.try_into_protocol_message()?;
        match group.process_message(&self.provider, message)?.into_content() {
            ProcessedMessageContent::StagedCommitMessage(staged) => {
                group.merge_staged_commit(&self.provider, *staged)?;
                Ok(group.is_active())
            }
            _ => Err(JsError::new("not a commit")),
        }
    }

    pub fn members(&self, id: &str) -> Result<Vec<Member>, JsError> {
        self.group(id)?
            .members()
            .map(|member| {
                Ok(Member {
                    identity: identity_of(&member.credential)?,
                    public_key: member.signature_key,
                })
            })
            .collect()
    }

    pub fn message_key(&self, id: &str) -> Result<Vec<u8>, JsError> {
        Ok(self.group(id)?.export_secret(
            self.provider.crypto(),
            KEY_LABEL,
            id.as_bytes(),
            KEY_BYTES,
        )?)
    }
}

#[wasm_bindgen]
pub fn stretch(secret: &[u8], salt: &[u8]) -> Result<Vec<u8>, JsError> {
    let failed = |err: argon2::Error| JsError::new(&err.to_string());
    let params =
        Params::new(STRETCH_KIB, STRETCH_PASSES, 1, Some(KEY_BYTES)).map_err(failed)?;
    let mut out = vec![0; KEY_BYTES];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(secret, salt, &mut out)
        .map_err(failed)?;
    Ok(out)
}

#[wasm_bindgen]
pub fn verify(public_key: &[u8], data: &[u8], signature: &[u8]) -> bool {
    OpenMlsRustCrypto::default()
        .crypto()
        .verify_signature(SCHEME, data, public_key, signature)
        .is_ok()
}
